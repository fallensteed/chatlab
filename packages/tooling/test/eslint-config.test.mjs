import { describe, expect, it } from 'vitest';
import {
  chatlabEslintConfig as config,
  MAX_COGNITIVE_COMPLEXITY,
  MAX_FUNCTION_LINES,
} from '../src/eslint-config.mjs';

const ruleValue = (name) =>
  config
    .filter((entry) => !entry.files)
    .map((entry) => entry.rules?.[name])
    .findLast((value) => value !== undefined);

describe('shared ESLint config', () => {
  it('limits cognitive complexity to 10 (ADR-008)', () => {
    expect(MAX_COGNITIVE_COMPLEXITY).toBe(10);
    expect(ruleValue('sonarjs/cognitive-complexity')).toEqual(['error', 10]);
  });

  it('limits functions to 40 lines', () => {
    expect(MAX_FUNCTION_LINES).toBe(40);
    expect(ruleValue('max-lines-per-function')[1].max).toBe(40);
  });

  it('forbids any and non-null assertions', () => {
    expect(ruleValue('@typescript-eslint/no-explicit-any')).toBe('error');
    expect(ruleValue('@typescript-eslint/no-non-null-assertion')).toBe('error');
  });
});
