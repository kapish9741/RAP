// Shared ESLint flat config. Each workspace package re-exports it from its own eslint.config.js.
import js from '@eslint/js';
import prettier from 'eslint-config-prettier';
import globals from 'globals';
import tseslint from 'typescript-eslint';

/**
 * Authorization must go through `can()` in packages/auth (ADR-0006).
 * Comparing a `.role` property anywhere else is a lint error.
 */
const noRoleComparisons = {
  selector: 'BinaryExpression > MemberExpression[property.name="role"]',
  message: 'Do not compare roles directly. Use can()/assertCan() from @roadside/auth.',
};

/** @param {{ tsconfigRootDir: string }} options */
export function base({ tsconfigRootDir }) {
  return tseslint.config(
    { ignores: ['dist/**', 'coverage/**', '.turbo/**', '**/*.config.{js,ts}'] },
    js.configs.recommended,
    ...tseslint.configs.recommendedTypeChecked,
    {
      languageOptions: {
        globals: { ...globals.es2023 },
        parserOptions: { projectService: true, tsconfigRootDir },
      },
      rules: {
        '@typescript-eslint/consistent-type-imports': 'error',
        '@typescript-eslint/no-unused-vars': [
          'error',
          { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
        ],
        '@typescript-eslint/switch-exhaustiveness-check': 'error',
        // Async functions often exist to satisfy an async interface (hooks, shutdown steps).
        '@typescript-eslint/require-await': 'off',
        eqeqeq: ['error', 'always'],
        'no-console': 'error',
        'no-restricted-syntax': ['error', noRoleComparisons],
      },
    },
    {
      files: ['**/*.test.ts', '**/*.spec.ts'],
      rules: { '@typescript-eslint/no-floating-promises': 'off' },
    },
    prettier,
  );
}

/** Lets packages/auth compare roles; it is the one place that implements the permission model. */
export const allowRoleComparisons = {
  rules: { 'no-restricted-syntax': 'off' },
};
