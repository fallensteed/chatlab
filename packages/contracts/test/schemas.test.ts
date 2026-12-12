import { describe, expect, it } from 'vitest';
import { idSchema, pageRequestSchema, MAX_PAGE_SIZE, DEFAULT_PAGE_SIZE } from '../src/index';

describe('idSchema', () => {
  it('accepts a UUID', () => {
    const id = '0b9d1c0e-6c1f-4a53-9a55-3f1d2a4f8e10';
    expect(idSchema.parse(id)).toBe(id);
  });

  it.each(['', 'abc', '123', '0b9d1c0e-6c1f-4a53-9a55'])('rejects %j', (value) => {
    expect(idSchema.safeParse(value).success).toBe(false);
  });
});

describe('pageRequestSchema', () => {
  it('uses the default size and no cursor when empty', () => {
    expect(pageRequestSchema.parse({})).toEqual({ limit: DEFAULT_PAGE_SIZE });
  });

  it('coerces a query-string limit to a number', () => {
    expect(pageRequestSchema.parse({ limit: '25', cursor: 'next' })).toEqual({
      limit: 25,
      cursor: 'next',
    });
  });

  it.each([0, -1, 1.5, MAX_PAGE_SIZE + 1])('rejects limit %s', (limit) => {
    expect(pageRequestSchema.safeParse({ limit }).success).toBe(false);
  });

  it('rejects an empty cursor', () => {
    expect(pageRequestSchema.safeParse({ cursor: '' }).success).toBe(false);
  });
});
