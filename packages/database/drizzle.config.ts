import { defineConfig } from 'drizzle-kit';

// Only `generate` (schema → SQL files) is used; migrations are applied by src/migrate.ts.
export default defineConfig({
  dialect: 'postgresql',
  schema: './src/schema/index.ts',
  out: './migrations',
  strict: true,
});
