import { createDb } from './client.js';
import { seedCatalog } from './seed/seed.js';

const url = process.env.DATABASE_URL;
if (!url) {
  process.stderr.write('DATABASE_URL is not set.\n');
  process.exit(1);
}
const handle = createDb({ connectionString: url, max: 1, applicationName: 'roadside-seed' });
try {
  await seedCatalog(handle.db);
  process.stdout.write('Reference data, service categories and pilot prices seeded.\n');
} finally {
  await handle.close();
}
