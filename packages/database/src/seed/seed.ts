import { sql } from 'drizzle-orm';

import type { Database } from '../client.js';
import { newId } from '../ids.js';
import { equipment, skills } from '../schema/index.js';
import { equipmentSeeds, skillSeeds } from './reference-data.js';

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
