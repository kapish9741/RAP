import { defineConfig } from 'vitest/config';

// Integration tests share one real PostGIS database, so files run one at a time.
export default defineConfig({
  test: {
    include: ['src/**/*.int.test.ts'],
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 60_000,
  },
});
