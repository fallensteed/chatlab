import { describe, expect, it } from 'vitest';
import { COVERAGE_THRESHOLD, createVitestConfig } from '../src/vitest-preset.mjs';

describe('createVitestConfig', () => {
  it('requires 95 percent on all four coverage metrics', () => {
    const { thresholds } = createVitestConfig().test.coverage;
    expect(COVERAGE_THRESHOLD).toBe(95);
    expect(thresholds).toEqual({ lines: 95, branches: 95, functions: 95, statements: 95 });
  });

  it('defaults to the node environment and lets a package pick another', () => {
    expect(createVitestConfig().test.environment).toBe('node');
    expect(createVitestConfig({ environment: 'jsdom' }).test.environment).toBe('jsdom');
  });

  it('passes through coverage exclusions declared by a package', () => {
    const config = createVitestConfig({ coverageExclude: ['src/main.ts'] });
    expect(config.test.coverage.exclude).toEqual(['src/main.ts']);
  });
});
