// Deploy step (Cloud Run Job): applies pending migrations, then exits. Never run on server start.
// In the image the migrations sit next to dist/, which is where the bundled default points.
import { defaultMigrationsFolder, runMigrations } from '@roadside/database';

const url = process.env.DATABASE_URL;
if (!url) {
  process.stderr.write('DATABASE_URL is not set.\n');
  process.exit(1);
}
const folder = process.env.MIGRATIONS_DIR ?? defaultMigrationsFolder;
await runMigrations(url, folder);
process.stdout.write(`Migrations applied from ${folder}\n`);
