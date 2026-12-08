import type { ServiceCategory } from '@roadside/contracts';
import type { PricingRule } from '@roadside/domain';
import { and, asc, eq, isNull, schema, type Database } from '@roadside/database';

import { AppError } from '../../errors.js';

export async function listCategories(db: Database): Promise<ServiceCategory[]> {
  const [categories, types] = await Promise.all([
    db
      .select()
      .from(schema.serviceCategories)
      .where(eq(schema.serviceCategories.isActive, true))
      .orderBy(asc(schema.serviceCategories.sortOrder)),
    db.select().from(schema.categoryVehicleTypes),
  ]);
  return categories.map((c) => ({
    id: c.id,
    code: c.code,
    nameEn: c.nameEn,
    nameHi: c.nameHi,
    descriptionEn: c.descriptionEn,
    descriptionHi: c.descriptionHi,
    requiresTowing: c.requiresTowing,
    vehicleTypes: types.filter((t) => t.categoryId === c.id).map((t) => t.vehicleType),
  }));
}

export type CategoryRow = typeof schema.serviceCategories.$inferSelect;

/** An active category that supports the vehicle type, with its live price and requirements. */
export async function resolveCategory(
  db: Database,
  code: string,
  vehicleType: 'BIKE' | 'CAR',
): Promise<{
  category: CategoryRow;
  rule: PricingRule;
  skillCodes: string[];
  equipmentCodes: string[];
}> {
  const [category] = await db
    .select()
    .from(schema.serviceCategories)
    .where(
      and(eq(schema.serviceCategories.code, code), eq(schema.serviceCategories.isActive, true)),
    );
  if (!category) throw new AppError('VALIDATION', 'Unknown service', { categoryCode: ['unknown'] });
  const [supported] = await db
    .select()
    .from(schema.categoryVehicleTypes)
    .where(
      and(
        eq(schema.categoryVehicleTypes.categoryId, category.id),
        eq(schema.categoryVehicleTypes.vehicleType, vehicleType),
      ),
    );
  if (!supported)
    throw new AppError('VALIDATION', 'This service is not available for that vehicle', {
      vehicleType: ['unsupported'],
    });
  const [rule] = await db
    .select()
    .from(schema.pricingRules)
    .where(
      and(
        eq(schema.pricingRules.categoryId, category.id),
        eq(schema.pricingRules.vehicleType, vehicleType),
        isNull(schema.pricingRules.effectiveTo),
      ),
    );
  if (!rule)
    throw new AppError('SERVICE_UNAVAILABLE', 'Pricing is not configured for this service');
  const [skills, equipment] = await Promise.all([
    db
      .select({ code: schema.skills.code })
      .from(schema.categoryRequiredSkills)
      .innerJoin(schema.skills, eq(schema.skills.id, schema.categoryRequiredSkills.skillId))
      .where(eq(schema.categoryRequiredSkills.categoryId, category.id)),
    db
      .select({ code: schema.equipment.code })
      .from(schema.categoryRequiredEquipment)
      .innerJoin(
        schema.equipment,
        eq(schema.equipment.id, schema.categoryRequiredEquipment.equipmentId),
      )
      .where(eq(schema.categoryRequiredEquipment.categoryId, category.id)),
  ]);
  return {
    category,
    rule,
    skillCodes: skills.map((s) => s.code),
    equipmentCodes: equipment.map((e) => e.code),
  };
}
