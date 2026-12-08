import { and, eq, isNull, sql } from 'drizzle-orm';

import type { Database } from '../client.js';
import { newId } from '../ids.js';
import {
  categoryRequiredEquipment,
  categoryRequiredSkills,
  categoryVehicleTypes,
  equipment,
  pricingRules,
  serviceCategories,
  skills,
} from '../schema/index.js';
import { categorySeeds, equipmentSeeds, pricingSeeds, skillSeeds } from './reference-data.js';

/** Idempotent: inserts missing rows and refreshes names; safe to run on every deploy. */
export async function seedReferenceData(db: Database): Promise<void> {
  await db.transaction(async (tx) => {
    for (const seed of skillSeeds) {
      await tx
        .insert(skills)
        .values({ id: newId(), ...seed })
        .onConflictDoUpdate({
          target: skills.code,
          set: { nameEn: sql`excluded.name_en`, nameHi: sql`excluded.name_hi` },
        });
    }
    for (const seed of equipmentSeeds) {
      await tx
        .insert(equipment)
        .values({ id: newId(), ...seed })
        .onConflictDoUpdate({
          target: equipment.code,
          set: { nameEn: sql`excluded.name_en`, nameHi: sql`excluded.name_hi` },
        });
    }
  });
}

/**
 * Service categories with their requirements, plus an initial live price per category and
 * vehicle type. Prices are inserted only where no live rule exists, so admin edits survive.
 */
export async function seedCatalog(db: Database): Promise<void> {
  await seedReferenceData(db);
  await db.transaction(async (tx) => {
    for (const seed of categorySeeds) {
      const { vehicleTypes, skills: skillCodes, equipment: equipmentCodes, ...fields } = seed;
      const [category] = await tx
        .insert(serviceCategories)
        .values({ id: newId(), ...fields })
        .onConflictDoUpdate({
          target: serviceCategories.code,
          set: {
            nameEn: fields.nameEn,
            nameHi: fields.nameHi,
            descriptionEn: fields.descriptionEn,
            descriptionHi: fields.descriptionHi,
            sortOrder: fields.sortOrder,
          },
        })
        .returning();
      const categoryId = category!.id;
      for (const vehicleType of vehicleTypes) {
        await tx
          .insert(categoryVehicleTypes)
          .values({ categoryId, vehicleType })
          .onConflictDoNothing();
      }
      for (const code of skillCodes) {
        const [skill] = await tx.select().from(skills).where(eq(skills.code, code));
        await tx
          .insert(categoryRequiredSkills)
          .values({ categoryId, skillId: skill!.id })
          .onConflictDoNothing();
      }
      for (const code of equipmentCodes) {
        const [item] = await tx.select().from(equipment).where(eq(equipment.code, code));
        await tx
          .insert(categoryRequiredEquipment)
          .values({ categoryId, equipmentId: item!.id })
          .onConflictDoNothing();
      }
      for (const vehicleType of vehicleTypes) {
        const price = pricingSeeds[seed.code]?.[vehicleType];
        if (!price) continue;
        const [live] = await tx
          .select({ id: pricingRules.id })
          .from(pricingRules)
          .where(
            and(
              eq(pricingRules.categoryId, categoryId),
              eq(pricingRules.vehicleType, vehicleType),
              isNull(pricingRules.effectiveTo),
            ),
          );
        if (live) continue;
        await tx.insert(pricingRules).values({
          categoryId,
          vehicleType,
          baseFeePaise: price.base,
          visitFeePaise: price.visit,
          perKmPaise: price.perKm ?? 0,
          includedKm: price.includedKm ?? 0,
          nightSurchargeBps: 2500,
          cancellationFeePaise: price.cancel,
          cancellationGraceS: 120,
          commissionBps: 0,
        });
      }
    }
  });
}
