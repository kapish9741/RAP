import { createHash } from 'node:crypto';

import { and, eq, schema, type Database } from '@roadside/database';

import { AppError } from '../../errors.js';

export interface IdempotentResult<T> {
  status: number;
  body: T;
}

export function hashRequest(method: string, path: string, body: unknown): string {
  return createHash('sha256')
    .update(`${method} ${path}\n${JSON.stringify(body ?? null)}`)
    .digest('hex');
}

/** Postgres constraint name from a failed query (drizzle wraps the driver error in `cause`). */
export function violatedConstraint(error: unknown): string | undefined {
  const e = error as {
    code?: string;
    constraint?: string;
    cause?: { code?: string; constraint?: string };
  };
  const code = e.code ?? e.cause?.code;
  return code === '23505' ? (e.constraint ?? e.cause?.constraint) : undefined;
}

/**
 * Runs `work` exactly once per (scope, key) (architecture §7.6). The key row is inserted in the
 * same transaction as the mutation, so:
 * - a retry after success replays the stored response;
 * - a concurrent duplicate waits on the unique index, then replays;
 * - if the work fails, the transaction rolls back and the key is free to retry;
 * - reusing a key with a different body is rejected.
 */
export async function withIdempotency<T>(
  db: Database,
  input: { scope: string; key: string; requestHash: string },
  work: (tx: Database) => Promise<IdempotentResult<T>>,
): Promise<IdempotentResult<T>> {
  const replay = async (): Promise<IdempotentResult<T>> => {
    const [row] = await db
      .select()
      .from(schema.idempotencyKeys)
      .where(
        and(
          eq(schema.idempotencyKeys.scope, input.scope),
          eq(schema.idempotencyKeys.key, input.key),
        ),
      );
    if (!row) throw new AppError('CONFLICT', 'Request is being processed; retry shortly');
    if (row.requestHash !== input.requestHash) {
      throw new AppError(
        'IDEMPOTENCY_KEY_REUSED',
        'This Idempotency-Key was used for a different request',
      );
    }
    if (row.status !== 'DONE')
      throw new AppError('CONFLICT', 'Request is being processed; retry shortly');
    return { status: row.responseStatus ?? 200, body: row.responseBody as T };
  };

  try {
    return await db.transaction(async (tx) => {
      await tx
        .insert(schema.idempotencyKeys)
        .values({ scope: input.scope, key: input.key, requestHash: input.requestHash });
      const result = await work(tx);
      await tx
        .update(schema.idempotencyKeys)
        .set({ status: 'DONE', responseStatus: result.status, responseBody: result.body })
        .where(
          and(
            eq(schema.idempotencyKeys.scope, input.scope),
            eq(schema.idempotencyKeys.key, input.key),
          ),
        );
      return result;
    });
  } catch (error) {
    // Unique violation on the key: someone already ran (or is running) this request.
    if (violatedConstraint(error) === 'idempotency_keys_uq') return replay();
    throw error;
  }
}
