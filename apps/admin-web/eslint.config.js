import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';

import { base } from '@roadside/config/eslint';

export default [
  ...base({ tsconfigRootDir: import.meta.dirname }),
  reactHooks.configs.flat.recommended,
  reactRefresh.configs.vite,
];
