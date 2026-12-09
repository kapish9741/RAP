import type { PaymentView, QuoteView } from '@roadside/contracts';
import { asc, desc, eq, inArray, schema, type Database } from '@roadside/database';

export async function quotesFor(db: Database, bookingId: string): Promise<QuoteView[]> {
  const quotes = await db
    .select()
    .from(schema.quotations)
    .where(eq(schema.quotations.bookingId, bookingId))
    .orderBy(asc(schema.quotations.versionNo));
  if (quotes.length === 0) return [];
  const items = await db
    .select()
    .from(schema.quotationItems)
    .where(
      inArray(
        schema.quotationItems.quotationId,
        quotes.map((q) => q.id),
      ),
    )
    .orderBy(asc(schema.quotationItems.createdAt));
  return quotes.map((q) => ({
    id: q.id,
    versionNo: q.versionNo,
    status: q.status,
    items: items
      .filter((i) => i.quotationId === q.id)
      .map((i) => ({
        kind: i.kind,
        description: i.description,
        quantity: i.quantity,
        unitPricePaise: i.unitPricePaise,
        lineTotalPaise: i.lineTotalPaise,
      })),
    totalPaise: q.totalPaise,
    note: q.note,
    expiresAt: q.expiresAt.toISOString(),
    rejectionOutcome: q.rejectionOutcome,
  }));
}

export async function paymentFor(db: Database, bookingId: string): Promise<PaymentView | null> {
  const [p] = await db
    .select()
    .from(schema.payments)
    .where(eq(schema.payments.bookingId, bookingId))
    .orderBy(desc(schema.payments.createdAt))
    .limit(1);
  if (!p) return null;
  return {
    id: p.id,
    status: p.status,
    method: p.method,
    amountPaise: p.amountPaise,
    recordedAmountPaise: p.recordedAmountPaise,
    lines: (p.breakdown as { lines: PaymentView['lines'] }).lines,
    upiReference: p.upiReference,
    autoConfirmed: p.autoConfirmed,
  };
}

export async function reviewFor(db: Database, bookingId: string) {
  const [r] = await db.select().from(schema.reviews).where(eq(schema.reviews.bookingId, bookingId));
  return r ? { rating: r.rating, comment: r.comment, createdAt: r.createdAt.toISOString() } : null;
}
