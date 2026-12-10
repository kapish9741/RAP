import { defineConfig } from 'tsdown';

// Bundles each entry point with the workspace packages (which ship TypeScript source) into dist/.
// Third-party dependencies stay external and are installed in the runtime image.
export default defineConfig({
  entry: {
    main: 'src/entry/main.ts',
    api: 'src/entry/api.ts',
    realtime: 'src/entry/realtime.ts',
    worker: 'src/entry/worker.ts',
    'admin-create': 'src/cli/admin-create.ts',
    migrate: 'src/cli/migrate.ts',
  },
  format: 'esm',
  platform: 'node',
  target: 'node22',
  outDir: 'dist',
  clean: true,
  sourcemap: true,
  noExternal: [/^@roadside\//],
});
