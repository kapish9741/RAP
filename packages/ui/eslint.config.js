import reactHooks from 'eslint-plugin-react-hooks';

import { base } from '@roadside/config/eslint';

export default [
  ...base({ tsconfigRootDir: import.meta.dirname }),
  reactHooks.configs.flat.recommended,
];
