// Creates N approved, simulated mechanics with a known password for k6 runs.
// Usage: LOADTEST_PASSWORD=... pnpm --filter @roadside/server loadtest:seed -- --count 50
// Refuses production (the accounts are flagged is_simulated and never dispatched there).
import { parseArgs } from 'node:util';

import { hashPassword } from 'better-auth/crypto';

import { createDb, eq, inArray, newId, schema, seedCatalog } from '@roadside/database';
import { SONIPAT_LANDMARKS, jitter } from '@roadside/simulator';

const { values } = parseArgs({
  // pnpm forwards a literal `--` before script arguments.
  args: process.argv.slice(2).filter((a) => a !== '--'),
  options: { count: { type: 'string', default: '20' } },
});
if (process.env.APP_ENV === 'production') {
  process.stderr.write('Refusing to seed load-test accounts in production.\n');
  process.exit(1);
}
const password = process.env.LOADTEST_PASSWORD;
const url = process.env.DATABASE_URL;
if (!password || password.length < 12 || !url) {
  process.stderr.write('Set DATABASE_URL and LOADTEST_PASSWORD (12+ chars).\n');
  process.exit(1);
}
const count = Math.min(500, Number(values.count));
const handle = createDb({
  connectionString: url,
  max: 2,
  applicationName: 'roadside-loadtest-seed',
});
try {
  const db = handle.db;
  await seedCatalog(db);
  const hash = await hashPassword(password);
  const skills = await db
    .select()
    .from(schema.skills)
    .where(inArray(schema.skills.code, ['TYRE_REPAIR', 'BATTERY']));
  const kit = await db
    .select()
    .from(schema.equipment)
    .where(inArray(schema.equipment.code, ['PUNCTURE_KIT', 'JUMP_STARTER']));
  for (let i = 1; i <= count; i++) {
    const email = `load-${i}@sim.roadside.invalid`;
    const [existing] = await db.select().from(schema.users).where(eq(schema.users.email, email));
    if (existing) continue;
    const userId = newId();
    await db.transaction(async (tx) => {
      await tx.insert(schema.users).values({
        id: userId,
        name: `Load ${i}`,
        email,
        emailVerified: true,
        role: 'MECHANIC',
        isSimulated: true,
      });
      await tx.insert(schema.accounts).values({
        id: newId(),
        userId,
        accountId: userId,
        providerId: 'credential',
        password: hash,
      });
      const [m] = await tx
        .insert(schema.mechanicProfiles)
        .values({
          userId,
          displayName: `Load ${i}`,
          phoneE164: `+919888${String(i).padStart(6, '0')}`,
          verificationStatus: 'APPROVED',
          baseLocation: jitter(SONIPAT_LANDMARKS[i % SONIPAT_LANDMARKS.length]!, 3000),
          serviceRadiusM: 20_000,
          isSimulated: true,
        })
        .returning();
      await tx
        .insert(schema.mechanicSkills)
        .values(skills.map((s) => ({ mechanicId: m!.id, skillId: s.id })));
      await tx
        .insert(schema.mechanicEquipment)
        .values(kit.map((e) => ({ mechanicId: m!.id, equipmentId: e.id })));
      await tx
        .insert(schema.mechanicVehicleTypes)
        .values([{ mechanicId: m!.id, vehicleType: 'BIKE' as const }]);
    });
  }
  process.stdout.write(`Load-test mechanics ready: load-1 … load-${count}@sim.roadside.invalid\n`);
} finally {
  await handle.close();
}
