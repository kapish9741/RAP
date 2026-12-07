import { createHash } from 'node:crypto';

import type { Principal } from '@roadside/auth';
import type { DocumentKind, MechanicProfile, VehicleType } from '@roadside/contracts';
import {
  canEdit,
  maskAadhaarLast4,
  verificationMachine,
  type ProfileFieldGroup,
} from '@roadside/domain';
import { and, eq, inArray, newId, schema, sql, type Database } from '@roadside/database';
import {
  documentMimeTypes,
  imageMimeTypes,
  storageKeys,
  validateUpload,
  type Storage,
} from '@roadside/storage';

import { AppError } from '../../errors.js';
import { recordAudit, type RequestMeta } from '../audit/audit.js';
import {
  buildMechanicView,
  mechanicByUser,
  requireMechanicByUser,
  type MechanicRow,
} from './view.js';

export const MAX_DOCUMENT_BYTES = 10 * 1024 * 1024;
export const MAX_PHOTO_BYTES = 5 * 1024 * 1024;

interface Deps {
  db: Database;
  storage: Storage;
}

function assertEditable(row: MechanicRow, group: ProfileFieldGroup): void {
  if (!canEdit(row.verificationStatus, group)) {
    throw new AppError(
      'STATE_CONFLICT',
      `These details can't be changed while your profile is ${row.verificationStatus}`,
    );
  }
}

/**
 * Turns a customer account with no customer activity into a mechanic with a DRAFT profile.
 * Idempotent for accounts that are already mechanics. One role per account (ADR-0006).
 * Callers authorise `mechanic:onboard`, which only customers hold.
 */
export async function startOnboarding(
  deps: Deps,
  principal: Extract<Principal, { kind: 'user' }>,
  user: { name: string },
  meta: RequestMeta,
): Promise<MechanicProfile> {
  const existing = await mechanicByUser(deps.db, principal.userId);
  if (existing) return buildMechanicView(deps.db, deps.storage, existing);

  const row = await deps.db.transaction(async (tx) => {
    const [vehicles] = await tx
      .select({ n: sql<number>`count(*)::int` })
      .from(schema.vehicles)
      .where(eq(schema.vehicles.ownerUserId, principal.userId));
    if ((vehicles?.n ?? 0) > 0) {
      throw new AppError(
        'CONFLICT',
        'This account is already used as a customer; register with another email',
      );
    }
    await tx
      .update(schema.users)
      .set({ role: 'MECHANIC' })
      .where(eq(schema.users.id, principal.userId));
    const [created] = await tx
      .insert(schema.mechanicProfiles)
      .values({ userId: principal.userId, displayName: user.name })
      .returning();
    await recordAudit(
      tx,
      principal,
      { action: 'mechanic.onboarding_started', entityType: 'mechanic', entityId: created!.id },
      meta,
    );
    return created!;
  });
  return buildMechanicView(deps.db, deps.storage, row);
}

export async function getOwnProfile(deps: Deps, userId: string): Promise<MechanicProfile> {
  return buildMechanicView(deps.db, deps.storage, await requireMechanicByUser(deps.db, userId));
}

export async function updateIdentity(
  deps: Deps,
  userId: string,
  input: {
    displayName: string;
    phoneE164: string;
    ownVehicleDesc?: string | null | undefined;
    ownVehicleReg?: string | null | undefined;
    aadhaarLast4?: string | null | undefined;
  },
): Promise<MechanicProfile> {
  const row = await requireMechanicByUser(deps.db, userId);
  assertEditable(row, 'identity');
  const [updated] = await deps.db
    .update(schema.mechanicProfiles)
    .set({
      displayName: input.displayName,
      phoneE164: input.phoneE164,
      ownVehicleDesc: input.ownVehicleDesc ?? null,
      ownVehicleReg: input.ownVehicleReg ?? null,
      ...(input.aadhaarLast4 ? { aadhaarMasked: maskAadhaarLast4(input.aadhaarLast4) } : {}),
    })
    .where(eq(schema.mechanicProfiles.id, row.id))
    .returning();
  return buildMechanicView(deps.db, deps.storage, updated!);
}

export async function updateOperational(
  deps: Deps,
  userId: string,
  input: { baseLocation: { lat: number; lng: number }; serviceRadiusM: number },
): Promise<MechanicProfile> {
  const row = await requireMechanicByUser(deps.db, userId);
  assertEditable(row, 'operational');
  const [updated] = await deps.db
    .update(schema.mechanicProfiles)
    .set({ baseLocation: input.baseLocation, serviceRadiusM: input.serviceRadiusM })
    .where(eq(schema.mechanicProfiles.id, row.id))
    .returning();
  return buildMechanicView(deps.db, deps.storage, updated!);
}

export async function setCapabilities(
  deps: Deps,
  userId: string,
  input: { skills: string[]; equipment: string[]; vehicleTypes: VehicleType[] },
): Promise<MechanicProfile> {
  const row = await requireMechanicByUser(deps.db, userId);
  assertEditable(row, 'capabilities');
  const skillCodes = [...new Set(input.skills)];
  const equipmentCodes = [...new Set(input.equipment)];

  await deps.db.transaction(async (tx) => {
    const skills = skillCodes.length
      ? await tx.select().from(schema.skills).where(inArray(schema.skills.code, skillCodes))
      : [];
    const equipment = equipmentCodes.length
      ? await tx
          .select()
          .from(schema.equipment)
          .where(inArray(schema.equipment.code, equipmentCodes))
      : [];
    const unknown = [
      ...skillCodes.filter((c) => !skills.some((s) => s.code === c)),
      ...equipmentCodes.filter((c) => !equipment.some((e) => e.code === c)),
    ];
    if (unknown.length > 0)
      throw new AppError('VALIDATION', `Unknown codes: ${unknown.join(', ')}`);

    await tx.delete(schema.mechanicSkills).where(eq(schema.mechanicSkills.mechanicId, row.id));
    await tx
      .delete(schema.mechanicEquipment)
      .where(eq(schema.mechanicEquipment.mechanicId, row.id));
    await tx
      .delete(schema.mechanicVehicleTypes)
      .where(eq(schema.mechanicVehicleTypes.mechanicId, row.id));
    if (skills.length) {
      await tx
        .insert(schema.mechanicSkills)
        .values(skills.map((s) => ({ mechanicId: row.id, skillId: s.id })));
    }
    if (equipment.length) {
      await tx
        .insert(schema.mechanicEquipment)
        .values(equipment.map((e) => ({ mechanicId: row.id, equipmentId: e.id })));
    }
    await tx.insert(schema.mechanicVehicleTypes).values(
      [...new Set(input.vehicleTypes)].map((vehicleType) => ({
        mechanicId: row.id,
        vehicleType,
      })),
    );
  });
  return getOwnProfile(deps, userId);
}

export async function setAvailability(
  deps: Deps,
  userId: string,
  slots: Array<{ dayOfWeek: number; start: string; end: string }>,
): Promise<MechanicProfile> {
  const row = await requireMechanicByUser(deps.db, userId);
  assertEditable(row, 'operational');
  await deps.db.transaction(async (tx) => {
    await tx
      .delete(schema.mechanicAvailability)
      .where(eq(schema.mechanicAvailability.mechanicId, row.id));
    if (slots.length) {
      await tx.insert(schema.mechanicAvailability).values(
        slots.map((s) => ({
          mechanicId: row.id,
          dayOfWeek: s.dayOfWeek,
          startLocal: s.start,
          endLocal: s.end,
        })),
      );
    }
  });
  return getOwnProfile(deps, userId);
}

export async function uploadDocument(
  deps: Deps,
  userId: string,
  kind: DocumentKind,
  bytes: Uint8Array,
): Promise<MechanicProfile> {
  const row = await requireMechanicByUser(deps.db, userId);
  assertEditable(row, 'identity');
  const { mime, extension } = await validateUpload(bytes, {
    allowed: documentMimeTypes,
    maxBytes: MAX_DOCUMENT_BYTES,
  });
  const id = newId();
  const key = storageKeys.mechanicDocument(row.id, id, extension);
  await deps.storage.put('private', key, bytes, mime);
  await deps.db.insert(schema.mechanicDocuments).values({
    id,
    mechanicId: row.id,
    kind,
    storageKey: key,
    mimeType: mime,
    sizeBytes: bytes.byteLength,
    sha256: createHash('sha256').update(bytes).digest('hex'),
  });
  return getOwnProfile(deps, userId);
}

export async function deleteDocument(
  deps: Deps,
  userId: string,
  documentId: string,
): Promise<MechanicProfile> {
  const row = await requireMechanicByUser(deps.db, userId);
  assertEditable(row, 'identity');
  const [deleted] = await deps.db
    .delete(schema.mechanicDocuments)
    .where(
      and(
        eq(schema.mechanicDocuments.id, documentId),
        eq(schema.mechanicDocuments.mechanicId, row.id),
      ),
    )
    .returning();
  if (!deleted) throw new AppError('NOT_FOUND', 'Document not found');
  await deps.storage.delete('private', deleted.storageKey);
  return getOwnProfile(deps, userId);
}

export async function uploadPhoto(
  deps: Deps,
  userId: string,
  bytes: Uint8Array,
): Promise<MechanicProfile> {
  const row = await requireMechanicByUser(deps.db, userId);
  assertEditable(row, 'identity');
  const { mime, extension } = await validateUpload(bytes, {
    allowed: imageMimeTypes,
    maxBytes: MAX_PHOTO_BYTES,
  });
  const key = storageKeys.avatar(userId, newId(), extension);
  await deps.storage.put('public', key, bytes, mime);
  await deps.db
    .update(schema.mechanicProfiles)
    .set({ photoKey: key })
    .where(eq(schema.mechanicProfiles.id, row.id));
  if (row.photoKey) await deps.storage.delete('public', row.photoKey).catch(() => undefined);
  return getOwnProfile(deps, userId);
}

export async function submitForVerification(
  deps: Deps,
  principal: Extract<Principal, { kind: 'user' }>,
  meta: RequestMeta,
): Promise<MechanicProfile> {
  const row = await requireMechanicByUser(deps.db, principal.userId);
  const view = await buildMechanicView(deps.db, deps.storage, row);
  if (view.gaps.length > 0) {
    throw new AppError('VALIDATION', 'Your profile is incomplete', { gaps: view.gaps });
  }
  const next = verificationMachine.next(row.verificationStatus, 'SUBMIT', 'MECHANIC');
  await deps.db.transaction(async (tx) => {
    const [updated] = await tx
      .update(schema.mechanicProfiles)
      .set({ verificationStatus: next, submittedAt: sql`now()`, rejectionReason: null })
      .where(
        and(
          eq(schema.mechanicProfiles.id, row.id),
          eq(schema.mechanicProfiles.verificationStatus, row.verificationStatus),
        ),
      )
      .returning({ id: schema.mechanicProfiles.id });
    if (!updated)
      throw new AppError('STATE_CONFLICT', 'Profile changed meanwhile; reload and try again');
    await recordAudit(
      tx,
      principal,
      {
        action: 'mechanic.submitted',
        entityType: 'mechanic',
        entityId: row.id,
        before: { status: row.verificationStatus },
        after: { status: next },
      },
      meta,
    );
  });
  return getOwnProfile(deps, principal.userId);
}
