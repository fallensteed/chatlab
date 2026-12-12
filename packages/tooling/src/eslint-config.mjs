import js from '@eslint/js';
import sonarjs from 'eslint-plugin-sonarjs';
import tseslint from 'typescript-eslint';

/** Cognitive complexity and function length limits (ADR-008). */
export const MAX_COGNITIVE_COMPLEXITY = 10;
export const MAX_FUNCTION_LINES = 40;

/** Server modules; the boundary rule lets each import the others only through `index`. */
export const SERVER_MODULES = [
  'identity',
  'audit',
  'servers',
  'channels',
  'messaging',
  'files',
  'realtime',
  'admin',
];
const DOMAIN_FORBIDDEN_PACKAGES = ['fastify', 'drizzle-orm', 'pg', 'openid-client'];

const DOMAIN_FORBIDDEN_MESSAGE =
  'domain/ is pure: no framework, database or identity-provider imports';

const domainRestrictions = {
  paths: DOMAIN_FORBIDDEN_PACKAGES.map((name) => ({ name, message: DOMAIN_FORBIDDEN_MESSAGE })),
  patterns: [
    {
      group: DOMAIN_FORBIDDEN_PACKAGES.map((name) => `${name}/*`),
      message: DOMAIN_FORBIDDEN_MESSAGE,
    },
    { regex: '(^|/)(adapters|http)(/|$)', message: 'domain/ never imports adapters/ or http/' },
  ],
};

/** Matches an import of another module's file other than its index. */
const otherModuleInternals = (module) => ({
  regex: `(^|/)(${SERVER_MODULES.filter((name) => name !== module).join('|')})/(?!index(\\.[cm]?[jt]s)?$)`,
  message: 'import another module only through its index.ts',
});

const importRule = ({ paths = [], patterns = [] }) => ({
  'no-restricted-imports': ['error', { paths, patterns }],
});

/** Architecture rules of docs/architecture.md section 3, as lint config for apps/server. */
export const moduleBoundaryConfig = SERVER_MODULES.flatMap((module) => [
  {
    files: [`**/src/modules/${module}/**/*.ts`],
    rules: importRule({ patterns: [otherModuleInternals(module)] }),
  },
  {
    files: [`**/src/modules/${module}/domain/**/*.ts`],
    rules: importRule({
      paths: domainRestrictions.paths,
      patterns: [...domainRestrictions.patterns, otherModuleInternals(module)],
    }),
  },
]);

const STORAGE_MESSAGE = 'the web client keeps nothing in the browser (ADR-006)';
const BROWSER_STORAGE_GLOBALS = ['localStorage', 'sessionStorage', 'indexedDB', 'caches'];

const forbiddenProperty = (object, property) => ({ object, property, message: STORAGE_MESSAGE });

/** ADR-006: no browser storage, script cookies or service worker in web code. */
export const webStorageConfig = [
  {
    files: ['**/apps/web/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-globals': [
        'error',
        ...BROWSER_STORAGE_GLOBALS.map((name) => ({ name, message: STORAGE_MESSAGE })),
      ],
      'no-restricted-properties': [
        'error',
        forbiddenProperty('document', 'cookie'),
        forbiddenProperty('navigator', 'serviceWorker'),
        ...['window', 'globalThis'].flatMap((object) =>
          BROWSER_STORAGE_GLOBALS.map((property) => forbiddenProperty(object, property)),
        ),
      ],
    },
  },
];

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
  ...moduleBoundaryConfig,
  ...webStorageConfig,
  { files: ['**/*.test.*'], rules: { 'max-lines-per-function': 'off' } },
);
