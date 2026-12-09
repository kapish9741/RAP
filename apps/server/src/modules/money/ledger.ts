import type { Principal } from '@roadside/auth';
import type { LedgerView, PricingRuleView } from '@roadside/contracts';
import { and, desc, eq, isNull, schema, sql, type Database } from '@roadside/database';

import { AppError } from '../../errors.js';
import { recordAudit, type RequestMeta } from '../audit/audit.js';

export async function ledgerForMechanic(db: Database, mechanicId: string): Promise<LedgerView> {
  const [entries, [balance], [earned], [recent]] = await Promise.all([
    db
      .select()
      .from(schema.mechanicLedgerEntries)
      .where(eq(schema.mechanicLedgerEntries.mechanicId, mechanicId))
      .orderBy(desc(schema.mechanicLedgerEntries.createdAt))
      .limit(200),
    db
      .select({ sum: sql<string>`coalesce(sum(${schema.mechanicLedgerEntries.amountPaise}), 0)` })
      .from(schema.mechanicLedgerEntries)
      .where(eq(schema.mechanicLedgerEntries.mechanicId, mechanicId)),
    db
      .select({
        jobs: sql<number>`count(*)::int`,
        total: sql<string>`coalesce(sum(${schema.payments.amountPaise}), 0)`,
      })
      .from(schema.payments)
      .innerJoin(schema.bookings, eq(schema.bookings.id, schema.payments.bookingId))
      .where(
        and(eq(schema.bookings.mechanicId, mechanicId), eq(schema.payments.status, 'SETTLED')),
      ),
    db
      .select({ total: sql<string>`coalesce(sum(${schema.payments.amountPaise}), 0)` })
      .from(schema.payments)
      .innerJoin(schema.bookings, eq(schema.bookings.id, schema.payments.bookingId))
      .where(
        and(
          eq(schema.bookings.mechanicId, mechanicId),
          eq(schema.payments.status, 'SETTLED'),
          sql`${schema.payments.settledAt} > now() - interval '30 days'`,
        ),
      ),
  ]);
  return {
    balancePaise: Number(balance?.sum ?? 0),
    earnings: {
      jobs: earned?.jobs ?? 0,
      totalPaise: Number(earned?.total ?? 0),
      last30DaysPaise: Number(recent?.total ?? 0),
    },
    entries: entries.map((e) => ({
      id: e.id,
      kind: e.kind,
      amountPaise: e.amountPaise,
      memo: e.memo,
      bookingId: e.bookingId,
      createdAt: e.createdAt.toISOString(),
    })),
  };
}

export async function mechanicIdForUser(db: Database, userId: string): Promise<string> {
  const [m] = await db
    .select({ id: schema.mechanicProfiles.id })
    .from(schema.mechanicProfiles)
    .where(eq(schema.mechanicProfiles.userId, userId));
  if (!m) throw new AppError('NOT_FOUND', 'Mechanic profile not found');
  return m.id;
}

/** Admin records money received from (negative) or owed by (positive) a mechanic. Audited. */
export async function addLedgerEntry(
  db: Database,
  admin: Extract<Principal, { kind: 'user' }>,
  mechanicId: string,
  input: { kind: 'SETTLEMENT' | 'ADJUSTMENT'; amountPaise: number; memo: string },
  meta: RequestMeta,
) {
  await db.transaction(async (tx) => {
    const [entry] = await tx
      .insert(schema.mechanicLedgerEntries)
      .values({
        mechanicId,
        kind: input.kind,
        amountPaise: input.amountPaise,
        memo: input.memo,
        createdBy: admin.userId,
      })
      .returning();
    await recordAudit(
      tx,
      admin,
      {
        action: 'ledger.entry_added',
        entityType: 'mechanic',
        entityId: mechanicId,
        after: { entryId: entry!.id, ...input },
      },
      meta,
    );
  });
}

export async function livePricingRules(db: Database): Promise<PricingRuleView[]> {
  const rows = await db
    .select({
      rule: schema.pricingRules,
      code: schema.serviceCategories.code,
      nameEn: schema.serviceCategories.nameEn,
    })
    .from(schema.pricingRules)
    .innerJoin(
      schema.serviceCategories,
      eq(schema.serviceCategories.id, schema.pricingRules.categoryId),
    )
    .where(isNull(schema.pricingRules.effectiveTo))
    .orderBy(schema.serviceCategories.sortOrder, schema.pricingRules.vehicleType);
  return rows.map(({ rule: r, code, nameEn }) => ({
    id: r.id,
    categoryCode: code,
    categoryNameEn: nameEn,
    vehicleType: r.vehicleType,
    baseFeePaise: r.baseFeePaise,
    visitFeePaise: r.visitFeePaise,
    perKmPaise: r.perKmPaise,
    includedKm: r.includedKm,
    nightSurchargeBps: r.nightSurchargeBps,
    cancellationFeePaise: r.cancellationFeePaise,
    cancellationGraceS: r.cancellationGraceS,
    commissionBps: r.commissionBps,
    effectiveFrom: r.effectiveFrom.toISOString(),
  }));
}

/**
 * Prices are versioned, never edited: the live rule is closed and a new one inserted, so every past
 * request still points at the exact price it was quoted. Audited (architecture §12).
 */
export async function newPricingVersion(
  db: Database,
  admin: Extract<Principal, { kind: 'user' }>,
  ruleId: string,
  input: Omit<
    PricingRuleView,
    'id' | 'categoryCode' | 'categoryNameEn' | 'vehicleType' | 'effectiveFrom'
  >,
  meta: RequestMeta,
) {
  await db.transaction(async (tx) => {
    const [old] = await tx
      .update(schema.pricingRules)
      .set({ effectiveTo: sql`now()` })
      .where(and(eq(schema.pricingRules.id, ruleId), isNull(schema.pricingRules.effectiveTo)))
      .returning();
    if (!old) throw new AppError('STATE_CONFLICT', 'This price was changed meanwhile; reload');
    const [created] = await tx
      .insert(schema.pricingRules)
      .values({
        categoryId: old.categoryId,
        vehicleType: old.vehicleType,
        nightStartLocal: old.nightStartLocal,
        nightEndLocal: old.nightEndLocal,
        createdBy: admin.userId,
        ...input,
      })
      .returning();
    await recordAudit(
      tx,
      admin,
      {
        action: 'pricing.changed',
        entityType: 'pricing_rule',
        entityId: created!.id,
        before: old,
        after: created,
      },
      meta,
    );
  });
}
