import { timingSafeEqual } from 'node:crypto';

/** Constant-time check of the Worker's `X-Origin-Auth` header (ADR-0011). */
export function originAuthValid(presented: unknown, secret: string): boolean {
  if (typeof presented !== 'string') return false;
  const left = Buffer.from(presented);
  const right = Buffer.from(secret);
  return left.length === right.length && timingSafeEqual(left, right);
}
