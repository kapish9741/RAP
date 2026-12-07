import type { MechanicProfile } from '@roadside/contracts';
import { onboardingGaps } from '@roadside/domain';
import { asc, eq, schema, type Database } from '@roadside/database';
import type { Storage } from '@roadside/storage';

import { AppError } from '../../errors.js';

export type MechanicRow = typeof schema.mechanicProfiles.$inferSelect;

export async function mechanicByUser(
  db: Database,
  userId: string,
): Promise<MechanicRow | undefined> {
  const [row] = await db
    .select()
    .from(schema.mechanicProfiles)
    .where(eq(schema.mechanicProfiles.userId, userId));
  return row;
}

export async function requireMechanicByUser(db: Database, userId: string): Promise<MechanicRow> {
  const row = await mechanicByUser(db, userId);
  if (!row) throw new AppError('NOT_FOUND', 'Start mechanic onboarding first');
  return row;
}

/** Assembles the full profile view (capabilities, hours, documents, onboarding gaps). */
export async function buildMechanicView(
  db: Database,
  storage: Storage,
  row: MechanicRow,
): Promise<MechanicProfile> {
  const id = row.id;
  const [skills, equipment, vehicleTypes, availability, documents] = await Promise.all([
    db
      .select({ code: schema.skills.code })
      .from(schema.mechanicSkills)
      .innerJoin(schema.skills, eq(schema.skills.id, schema.mechanicSkills.skillId))
      .where(eq(schema.mechanicSkills.mechanicId, id))
      .orderBy(asc(schema.skills.code)),
    db
      .select({ code: schema.equipment.code })
      .from(schema.mechanicEquipment)
      .innerJoin(schema.equipment, eq(schema.equipment.id, schema.mechanicEquipment.equipmentId))
      .where(eq(schema.mechanicEquipment.mechanicId, id))
      .orderBy(asc(schema.equipment.code)),
    db
      .select({ vehicleType: schema.mechanicVehicleTypes.vehicleType })
      .from(schema.mechanicVehicleTypes)
      .where(eq(schema.mechanicVehicleTypes.mechanicId, id)),
    db
      .select()
      .from(schema.mechanicAvailability)
      .where(eq(schema.mechanicAvailability.mechanicId, id))
      .orderBy(
        asc(schema.mechanicAvailability.dayOfWeek),
        asc(schema.mechanicAvailability.startLocal),
      ),
    db
      .select()
      .from(schema.mechanicDocuments)
      .where(eq(schema.mechanicDocuments.mechanicId, id))
      .orderBy(asc(schema.mechanicDocuments.createdAt)),
  ]);

  const view: MechanicProfile = {
    id,
    displayName: row.displayName,
    phoneE164: row.phoneE164,
    photoUrl: row.photoKey ? storage.publicUrl(row.photoKey) : null,
    verificationStatus: row.verificationStatus,
    rejectionReason: row.rejectionReason,
    aadhaarMasked: row.aadhaarMasked,
    ownVehicleDesc: row.ownVehicleDesc,
    ownVehicleReg: row.ownVehicleReg,
    baseLocation: row.baseLocation,
    serviceRadiusM: row.serviceRadiusM,
    skills: skills.map((s) => s.code),
    equipment: equipment.map((e) => e.code),
    vehicleTypes: vehicleTypes.map((v) => v.vehicleType),
    availability: availability.map((a) => ({
      dayOfWeek: a.dayOfWeek,
      start: a.startLocal.slice(0, 5),
      end: a.endLocal.slice(0, 5),
    })),
    documents: documents.map((d) => ({
      id: d.id,
      kind: d.kind,
      mimeType: d.mimeType,
      sizeBytes: d.sizeBytes,
      reviewStatus: d.reviewStatus,
      createdAt: d.createdAt.toISOString(),
    })),
    gaps: [],
    submittedAt: row.submittedAt?.toISOString() ?? null,
    ratingAvg: Number(row.ratingAvg),
    ratingCount: row.ratingCount,
  };
  view.gaps = onboardingGaps({
    displayName: view.displayName,
    phoneE164: view.phoneE164,
    hasPhoto: row.photoKey !== null,
    hasBaseLocation: row.baseLocation !== null,
    vehicleTypeCount: view.vehicleTypes.length,
    skillCount: view.skills.length,
    documentKinds: view.documents.map((d) => d.kind),
  });
  return view;
}
