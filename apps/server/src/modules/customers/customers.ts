import type { CustomerProfile, Vehicle, VehicleInput } from '@roadside/contracts';
import { and, desc, eq, isNull, schema, sql, type Database } from '@roadside/database';

import { AppError } from '../../errors.js';

function toVehicle(row: typeof schema.vehicles.$inferSelect): Vehicle {
  return {
    id: row.id,
    vehicleType: row.vehicleType,
    make: row.make,
    model: row.model,
    regNumber: row.regNumber,
    colour: row.colour,
    createdAt: row.createdAt.toISOString(),
  };
}

export async function getCustomerProfile(db: Database, userId: string): Promise<CustomerProfile> {
  const [row] = await db
    .select({
      name: schema.users.name,
      email: schema.users.email,
      phoneE164: schema.users.phoneE164,
      preferredLocale: schema.users.preferredLocale,
      consentVersion: schema.customerProfiles.consentVersion,
    })
    .from(schema.users)
    .leftJoin(schema.customerProfiles, eq(schema.customerProfiles.userId, schema.users.id))
    .where(eq(schema.users.id, userId));
  if (!row) throw new AppError('NOT_FOUND', 'User not found');
  return row;
}

export async function updateCustomerProfile(
  db: Database,
  userId: string,
  input: {
    name?: string | undefined;
    phoneE164?: string | null | undefined;
    preferredLocale?: 'en' | 'hi' | undefined;
    acceptConsentVersion?: string | undefined;
  },
): Promise<CustomerProfile> {
  await db.transaction(async (tx) => {
    const userUpdate = {
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.phoneE164 !== undefined ? { phoneE164: input.phoneE164 } : {}),
      ...(input.preferredLocale !== undefined ? { preferredLocale: input.preferredLocale } : {}),
    };
    if (Object.keys(userUpdate).length > 0) {
      await tx.update(schema.users).set(userUpdate).where(eq(schema.users.id, userId));
    }
    if (input.acceptConsentVersion) {
      await tx
        .insert(schema.customerProfiles)
        .values({ userId, consentVersion: input.acceptConsentVersion, consentAt: new Date() })
        .onConflictDoUpdate({
          target: schema.customerProfiles.userId,
          set: { consentVersion: input.acceptConsentVersion, consentAt: sql`now()` },
        });
    }
  });
  return getCustomerProfile(db, userId);
}

export async function listVehicles(db: Database, userId: string): Promise<Vehicle[]> {
  const rows = await db
    .select()
    .from(schema.vehicles)
    .where(and(eq(schema.vehicles.ownerUserId, userId), isNull(schema.vehicles.deletedAt)))
    .orderBy(desc(schema.vehicles.createdAt));
  return rows.map(toVehicle);
}

export async function createVehicle(
  db: Database,
  userId: string,
  input: VehicleInput,
): Promise<Vehicle> {
  const active = await listVehicles(db, userId);
  if (active.length >= 10) throw new AppError('CONFLICT', 'You can save up to 10 vehicles');
  const [row] = await db
    .insert(schema.vehicles)
    .values({
      ownerUserId: userId,
      ...input,
      regNumber: input.regNumber ?? null,
      colour: input.colour ?? null,
    })
    .returning();
  return toVehicle(row!);
}

function ownVehicle(userId: string, vehicleId: string) {
  return and(
    eq(schema.vehicles.id, vehicleId),
    eq(schema.vehicles.ownerUserId, userId),
    isNull(schema.vehicles.deletedAt),
  );
}

export async function updateVehicle(
  db: Database,
  userId: string,
  vehicleId: string,
  input: VehicleInput,
): Promise<Vehicle> {
  const [row] = await db
    .update(schema.vehicles)
    .set({ ...input, regNumber: input.regNumber ?? null, colour: input.colour ?? null })
    .where(ownVehicle(userId, vehicleId))
    .returning();
  if (!row) throw new AppError('NOT_FOUND', 'Vehicle not found');
  return toVehicle(row);
}

/** Soft delete: past bookings keep referencing the vehicle (ADR-0014). */
export async function deleteVehicle(
  db: Database,
  userId: string,
  vehicleId: string,
): Promise<void> {
  const [row] = await db
    .update(schema.vehicles)
    .set({ deletedAt: sql`now()` })
    .where(ownVehicle(userId, vehicleId))
    .returning({ id: schema.vehicles.id });
  if (!row) throw new AppError('NOT_FOUND', 'Vehicle not found');
}
