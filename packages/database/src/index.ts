export { createDb, type CreateDbOptions, type Database, type DbHandle } from './client.js';
export { newId } from './ids.js';
export { defaultMigrationsFolder, runMigrations } from './migrate.js';
export * as schema from './schema/index.js';
// Re-exported so every package uses this package's single drizzle-orm instance.
export {
  and,
  asc,
  count,
  desc,
  eq,
  gt,
  gte,
  inArray,
  isNotNull,
  isNull,
  lt,
  lte,
  max,
  ne,
  not,
  or,
  sql,
} from 'drizzle-orm';
export type { SQL } from 'drizzle-orm';
export { seedCatalog, seedReferenceData } from './seed/seed.js';
export { categorySeeds, equipmentSeeds, pricingSeeds, skillSeeds } from './seed/reference-data.js';
export type { LatLng } from './schema/geography.js';
