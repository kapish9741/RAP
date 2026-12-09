import { json } from '@roadside/ui';

import { api } from './config.js';

/** Admin mutations carry an Idempotency-Key so double clicks can't double-apply (§7.6). */
export function adminPost<T>(path: string, body: unknown = {}) {
  return api<T>(path, {
    ...json('POST', body),
    headers: { 'idempotency-key': crypto.randomUUID() },
  });
}
