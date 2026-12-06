import { roleSchema } from '@roadside/contracts';
import { resolveGuestPrincipal, type Auth, type Principal } from '@roadside/auth';
import type { Database } from '@roadside/database';

export interface SessionUser {
  id: string;
  name: string;
  email: string;
  emailVerified: boolean;
  role: string;
  preferredLocale: string;
  bannedAt?: Date | null;
}

export interface ResolvedPrincipal {
  principal: Principal;
  /** Present for user principals: the session's user record. */
  user?: SessionUser;
}

function bearerToken(authorization: string | undefined): string | undefined {
  if (!authorization?.startsWith('Bearer ')) return undefined;
  return authorization.slice('Bearer '.length).trim() || undefined;
}

/**
 * Turns request credentials into a principal: a guest bearer token, or else the session cookie.
 * The role always comes from the database, never from the request.
 */
export async function resolvePrincipal(
  deps: { auth: Auth; db: Database },
  input: { headers: Headers; guestToken?: string | undefined },
): Promise<ResolvedPrincipal | null> {
  const guestToken =
    input.guestToken ?? bearerToken(input.headers.get('authorization') ?? undefined);
  if (guestToken) {
    const guest = await resolveGuestPrincipal(deps.db, guestToken);
    return guest ? { principal: guest } : null;
  }

  const session = await deps.auth.api.getSession({ headers: input.headers });
  if (!session) return null;
  const user = session.user as unknown as SessionUser;
  const role = roleSchema.safeParse(user.role);
  if (!role.success || user.bannedAt) return null;

  return { principal: { kind: 'user', userId: user.id, role: role.data }, user };
}

/** Converts Node's incoming header object into a Fetch `Headers`, which Better Auth expects. */
export function toFetchHeaders(raw: Record<string, string | string[] | undefined>): Headers {
  const headers = new Headers();
  for (const [key, value] of Object.entries(raw)) {
    if (value === undefined) continue;
    if (Array.isArray(value)) value.forEach((v) => headers.append(key, v));
    else headers.set(key, value);
  }
  return headers;
}
