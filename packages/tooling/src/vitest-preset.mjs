/** Minimum percentage every coverage metric must reach (ADR-008). */
export const COVERAGE_THRESHOLD = 95;

/** Builds the shared Vitest config; packages pass only what differs. */
export function createVitestConfig({ environment = 'node', coverageExclude = [] } = {}) {
  return {
    test: {
      environment,
      include: ['test/**/*.test.{ts,tsx,mjs}'],
      coverage: {
        provider: 'v8',
        include: ['src/**'],
        exclude: coverageExclude,
        reporter: ['text-summary', 'lcov', 'json-summary'],
        thresholds: {
          lines: COVERAGE_THRESHOLD,
          branches: COVERAGE_THRESHOLD,
          functions: COVERAGE_THRESHOLD,
          statements: COVERAGE_THRESHOLD,
        },
      },
    },
  };
}
