import { base } from '@roadside/config/eslint';

/** Module boundaries (architecture §2.1): api, realtime and worker never import each other. */
const forbid = (...dirs) => ({
  'no-restricted-imports': [
    'error',
    {
      patterns: dirs.map((dir) => ({
        group: [`**/${dir}/*`, `**/${dir}`],
        message: `Import through modules/ or infra/ instead of ${dir}/ (architecture §2.1).`,
      })),
    },
  ],
});

export default [
  ...base({ tsconfigRootDir: import.meta.dirname }),
  { files: ['src/api/**'], rules: forbid('realtime', 'worker') },
  { files: ['src/realtime/**'], rules: forbid('api', 'worker') },
  { files: ['src/worker/**'], rules: forbid('api', 'realtime') },
  { files: ['src/modules/**', 'src/infra/**'], rules: forbid('api', 'realtime', 'worker') },
];
