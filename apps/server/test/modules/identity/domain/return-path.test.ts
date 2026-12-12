import { describe, expect, it } from 'vitest';
import { resolveReturnPath } from '../../../../src/modules/identity/domain/return-path';

describe('resolveReturnPath', () => {
  it.each([
    ['/', '/'],
    ['/s/x/c/y?a=1', '/s/x/c/y?a=1'],
    ['//evil', '/'],
    ['/\\evil', '/'],
    ['https://x', '/'],
    ['/a\r\nb', '/'],
    [`/${'a'.repeat(512)}`, '/'],
    ['', '/'],
    [undefined, '/'],
    [42, '/'],
  ])('resolves %j to %j', (input, expected) => {
    expect(resolveReturnPath(input)).toBe(expected);
  });
});
