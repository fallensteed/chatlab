import js from '@eslint/js';
import sonarjs from 'eslint-plugin-sonarjs';
import tseslint from 'typescript-eslint';

/** Cognitive complexity and function length limits (ADR-008). */
export const MAX_COGNITIVE_COMPLEXITY = 10;
export const MAX_FUNCTION_LINES = 40;

/** Shared flat ESLint config: type-aware strict TypeScript plus sonarjs. */
export const chatlabEslintConfig = tseslint.config(
  {
    ignores: [
      '**/dist/**',
      '**/coverage/**',
      '**/node_modules/**',
      'logs/**',
      '**/*.sh',
    ] /* shell scripts are not JavaScript */,
  },
  js.configs.recommended,
  ...tseslint.configs.strictTypeChecked,
  sonarjs.configs.recommended,
  {
    languageOptions: {
      parserOptions: { projectService: true },
    },
    rules: {
      'sonarjs/cognitive-complexity': ['error', MAX_COGNITIVE_COMPLEXITY],
      'max-lines-per-function': ['error', { max: MAX_FUNCTION_LINES, skipComments: true }],
      '@typescript-eslint/no-non-null-assertion': 'error',
      '@typescript-eslint/no-explicit-any': 'error',
      'no-restricted-exports': ['error', { restrictDefaultExports: { direct: true } }],
    },
  },
  { files: ['**/*.mjs'], ...tseslint.configs.disableTypeChecked },
  { files: ['**/*.config.*'], rules: { 'no-restricted-exports': 'off' } }, // tools require a default export
  { files: ['**/*.test.*'], rules: { 'max-lines-per-function': 'off' } },
);
