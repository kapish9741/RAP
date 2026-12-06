import { allowRoleComparisons, base } from '@roadside/config/eslint';

// The permission model lives here, so this is the one package allowed to look at roles.
export default [...base({ tsconfigRootDir: import.meta.dirname }), allowRoleComparisons];
