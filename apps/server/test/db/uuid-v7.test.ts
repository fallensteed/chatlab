import { describe, expect, it } from 'vitest';
import { uuidV7 } from '../../src/db/uuid-v7';

const UUID_V7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe('uuidV7', () => {
  it('puts the millisecond time first, then version 7 and the RFC 9562 variant', () => {
    const id = uuidV7(0x0123456789ab, new Uint8Array(10).fill(0xff));
    expect(id).toBe('01234567-89ab-7fff-bfff-ffffffffffff');
  });

  it('keeps only the random bits that are not version or variant', () => {
    const id = uuidV7(0, new Uint8Array(10));
    expect(id).toBe('00000000-0000-7000-8000-000000000000');
  });

  it('sorts by creation time', () => {
    const earlier = uuidV7(1_000, new Uint8Array(10).fill(0xff));
    const later = uuidV7(1_001, new Uint8Array(10));
    expect(earlier < later).toBe(true);
  });

  it('uses the clock and fresh randomness by default', () => {
    const first = uuidV7();
    const second = uuidV7();
    expect(first).toMatch(UUID_V7);
    expect(second).not.toBe(first);
  });
});
