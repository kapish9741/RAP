import { randomBytes } from 'node:crypto';

import { hashPassword } from 'better-auth/crypto';

import { and, eq, inArray, newId, schema, type Database } from '@roadside/database';

import { SONIPAT_LANDMARKS, jitter } from './landmarks.js';

export interface BotAccount {
  index: number;
  name: string;
  email: string;
  password: string;
  userId: string;
  mechanicId: string;
  base: { lat: number; lng: number };
  canTow: boolean;
}

const ALL_SKILLS = [
  'TYRE_REPAIR',
  'BATTERY',
  'MINOR_MECHANICAL',
  'FUEL_DELIVERY',
  'LOCKOUT',
  'DIAGNOSTICS',
];
const ALL_EQUIPMENT = [
  'PUNCTURE_KIT',
  'AIR_COMPRESSOR',
  'JUMP_STARTER',
  'SPARE_BATTERY',
  'TOOLKIT',
  'FUEL_CAN',
  'LOCKOUT_KIT',
  'OBD_SCANNER',
];

/**
 * Creates (or refreshes) N demo mechanics: verified, `is_simulated = true`, shown with a DEMO badge
 * everywhere. A fresh random password is set on every run and kept only in memory.
 */
export async function ensureBots(db: Database, count: number): Promise<BotAccount[]> {
  const accounts: BotAccount[] = [];
  const [skills, equipment] = await Promise.all([
    db
      .select()
      .from(schema.skills)
      .where(inArray(schema.skills.code, [...ALL_SKILLS, 'TOWING'])),
    db
      .select()
      .from(schema.equipment)
      .where(inArray(schema.equipment.code, [...ALL_EQUIPMENT, 'TOW_EQUIPMENT'])),
  ]);
  if (skills.length === 0)
    throw new Error('Reference data missing: run pnpm --filter @roadside/database db:seed');

  for (let index = 1; index <= count; index++) {
    const email = `bot-${index}@sim.roadside.invalid`;
    const name = `Demo Mechanic ${index}`;
    const password = randomBytes(18).toString('base64url');
    const hash = await hashPassword(password);
    const landmark = SONIPAT_LANDMARKS[(index - 1) % SONIPAT_LANDMARKS.length]!;
    const base = jitter(landmark, 1500);
    const canTow = index % 4 === 0;

    const account = await db.transaction(async (tx) => {
      const [existing] = await tx.select().from(schema.users).where(eq(schema.users.email, email));
      const userId = existing?.id ?? newId();
      if (!existing) {
        await tx
          .insert(schema.users)
          .values({
            id: userId,
            name,
            email,
            emailVerified: true,
            role: 'MECHANIC',
            isSimulated: true,
          });
        await tx
          .insert(schema.accounts)
          .values({
            id: newId(),
            userId,
            accountId: userId,
            providerId: 'credential',
            password: hash,
          });
      } else {
        await tx
          .update(schema.accounts)
          .set({ password: hash })
          .where(
            and(eq(schema.accounts.userId, userId), eq(schema.accounts.providerId, 'credential')),
          );
      }
      const [profile] = await tx
        .insert(schema.mechanicProfiles)
        .values({
          userId,
          displayName: name,
          phoneE164: `+919999${String(index).padStart(6, '0')}`,
          verificationStatus: 'APPROVED',
          baseLocation: base,
          serviceRadiusM: 15_000,
          ownVehicleDesc: canTow ? 'Tow truck (demo)' : 'Splendor (demo)',
          isSimulated: true,
        })
        .onConflictDoUpdate({
          target: schema.mechanicProfiles.userId,
          set: { verificationStatus: 'APPROVED', baseLocation: base, isSimulated: true },
        })
        .returning();
      const mechanicId = profile!.id;
      await tx
        .delete(schema.mechanicSkills)
        .where(eq(schema.mechanicSkills.mechanicId, mechanicId));
      await tx
        .delete(schema.mechanicEquipment)
        .where(eq(schema.mechanicEquipment.mechanicId, mechanicId));
      await tx
        .delete(schema.mechanicVehicleTypes)
        .where(eq(schema.mechanicVehicleTypes.mechanicId, mechanicId));
      const mySkills = skills.filter((s) => (canTow ? true : s.code !== 'TOWING'));
      const myKit = equipment.filter((e) => (canTow ? true : e.code !== 'TOW_EQUIPMENT'));
      await tx
        .insert(schema.mechanicSkills)
        .values(mySkills.map((s) => ({ mechanicId, skillId: s.id })));
      await tx
        .insert(schema.mechanicEquipment)
        .values(myKit.map((e) => ({ mechanicId, equipmentId: e.id })));
      await tx.insert(schema.mechanicVehicleTypes).values([
        { mechanicId, vehicleType: 'BIKE' as const },
        { mechanicId, vehicleType: 'CAR' as const },
      ]);
      return { userId, mechanicId };
    });
    accounts.push({ index, name, email, password, base, canTow, ...account });
  }
  return accounts;
}
