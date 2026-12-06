import { runMigrations } from './migrate.js';

const url = process.env.DATABASE_URL;
if (!url) {
  process.stderr.write('DATABASE_URL is not set. Copy .env.example to .env at the repo root.\n');
  process.exit(1);
}

await runMigrations(url);
process.stdout.write(`Migrations applied to ${new URL(url).pathname.slice(1)}\n`);
