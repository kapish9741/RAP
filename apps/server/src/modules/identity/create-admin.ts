import { hashPassword } from 'better-auth/crypto';

import { newId, schema, sql, type Database } from '@roadside/database';

export class UserExistsError extends Error {
  constructor(email: string) {
    super(`A user with email ${email} already exists.`);
    this.name = 'UserExistsError';
  }
}

/**
 * Creates a verified ADMIN with an email/password credential in Better Auth's format.
 * Admins are only ever created this way, never through sign-up (ADR-0006).
 */
export async function createAdmin(
  db: Database,
  input: { email: string; name: string; password: string },
): Promise<string> {
  const email = input.email.toLowerCase();
  const [existing] = await db
    .select({ id: schema.users.id })
    .from(schema.users)
    .where(sql`lower(${schema.users.email}) = ${email}`);
  if (existing) throw new UserExistsError(email);

  const userId = newId();
  const passwordHash = await hashPassword(input.password);
  await db.transaction(async (tx) => {
    await tx
      .insert(schema.users)
      .values({ id: userId, name: input.name, email, emailVerified: true, role: 'ADMIN' });
    // Better Auth stores email/password credentials as a `credential` account keyed by user id.
    await tx.insert(schema.accounts).values({
      id: newId(),
      userId,
      accountId: userId,
      providerId: 'credential',
      password: passwordHash,
    });
  });
  return userId;
}
