import { safeStorage } from '@roadside/ui';

const KEY = 'roadside.activeRequest';

/** The request a guest is tracking, plus the bearer token that proves it's theirs (ADR-0006). */
export interface TrackedRequest {
  requestId: string;
  guestToken: string | null;
}

export function saveTracked(t: TrackedRequest): void {
  safeStorage.set(KEY, JSON.stringify(t));
}

export function loadTracked(): TrackedRequest | null {
  try {
    const raw = safeStorage.get(KEY);
    return raw ? (JSON.parse(raw) as TrackedRequest) : null;
  } catch {
    return null;
  }
}

export function clearTracked(): void {
  safeStorage.set(KEY, '');
}

/** Headers that authenticate a guest for their own request; signed-in users rely on cookies. */
export function guestHeaders(requestId: string): Record<string, string> {
  const t = loadTracked();
  return t?.requestId === requestId && t.guestToken
    ? { authorization: `Bearer ${t.guestToken}` }
    : {};
}

export function newIdempotencyKey(): string {
  return crypto.randomUUID();
}
