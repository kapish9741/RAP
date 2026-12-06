// Creates an ADMIN account. Admins can never sign up through the API (ADR-0006).
// Usage: pnpm --filter @roadside/server admin:create --email you@example.com --name "Your Name"
// The password comes from ADMIN_PASSWORD, or a strong one is generated and printed once.
import { randomBytes } from 'node:crypto';
import { parseArgs } from 'node:util';

import { z } from 'zod';

import { createDb } from '@roadside/database';

import { UserExistsError, createAdmin } from '../modules/identity/create-admin.js';

const { values } = parseArgs({ options: { email: { type: 'string' }, name: { type: 'string' } } });
const args = z.object({ email: z.email(), name: z.string().min(2) }).safeParse(values);
const databaseUrl = process.env.DATABASE_URL;
if (!args.success || !databaseUrl) {
  process.stderr.write(
    'Usage: admin:create --email <email> --name <name>   (needs DATABASE_URL)\n',
  );
  process.exit(1);
}

const generated = !process.env.ADMIN_PASSWORD;
const password = process.env.ADMIN_PASSWORD ?? randomBytes(18).toString('base64url');
if (password.length < 12) {
  process.stderr.write('ADMIN_PASSWORD must be at least 12 characters.\n');
  process.exit(1);
}

const handle = createDb({ connectionString: databaseUrl, max: 1, applicationName: 'roadside-cli' });
try {
  const userId = await createAdmin(handle.db, { ...args.data, password });
  process.stdout.write(`Admin created: ${args.data.email.toLowerCase()} (${userId})\n`);
  if (generated) process.stdout.write(`Generated password (shown once): ${password}\n`);
} catch (error) {
  if (!(error instanceof UserExistsError)) throw error;
  process.stderr.write(`${error.message}\n`);
  process.exitCode = 1;
} finally {
  await handle.close();
}
