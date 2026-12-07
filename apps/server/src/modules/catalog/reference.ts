import type { ReferenceData } from '@roadside/contracts';
import { asc, schema, type Database } from '@roadside/database';

export async function loadReferenceData(db: Database): Promise<ReferenceData> {
  const columns = {
    code: schema.skills.code,
    nameEn: schema.skills.nameEn,
    nameHi: schema.skills.nameHi,
  };
  const [skills, equipment] = await Promise.all([
    db.select(columns).from(schema.skills).orderBy(asc(schema.skills.code)),
    db
      .select({
        code: schema.equipment.code,
        nameEn: schema.equipment.nameEn,
        nameHi: schema.equipment.nameHi,
      })
      .from(schema.equipment)
      .orderBy(asc(schema.equipment.code)),
  ]);
  return { skills, equipment };
}
