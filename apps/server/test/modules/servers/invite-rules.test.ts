import { describe, expect, it } from 'vitest';
import {
  decideAccept,
  expiryFor,
  type InviteFacts,
} from '../../../src/modules/servers/domain/invite';
import {
  generateInviteCode,
  hashInviteCode,
} from '../../../src/modules/servers/domain/invite-code';

const NOW = new Date('2026-01-01T00:00:00Z');
const HOUR_MS = 3_600_000;

const invite = (overrides: Partial<InviteFacts> = {}): InviteFacts => ({
  state: 'active',
  uses: 0,
  maxUses: null,
  expiresAt: new Date(NOW.getTime() + HOUR_MS),
  ...overrides,
});

describe('decideAccept', () => {
  it.each([
    ['joins and stays active without a use limit', invite(), false, 'join'],
    ['joins and stays active below the last use', invite({ uses: 1, maxUses: 3 }), false, 'join'],
    [
      'joins and exhausts on the last use',
      invite({ uses: 2, maxUses: 3 }),
      false,
      'joinAndExhaust',
    ],
    ['leaves an active member unchanged', invite({ uses: 2, maxUses: 3 }), true, 'alreadyMember'],
    ['sees an expired invite', invite({ expiresAt: NOW }), false, 'expired'],
    ['refuses an exhausted invite', invite({ state: 'exhausted' }), false, 'unusable'],
    ['refuses a revoked invite', invite({ state: 'revoked' }), false, 'unusable'],
    ['refuses an expired-state invite', invite({ state: 'expired' }), false, 'unusable'],
  ] as const)('%s', (_name, facts, isActiveMember, outcome) => {
    expect(decideAccept(facts, isActiveMember, NOW)).toBe(outcome);
  });
});

describe('expiryFor', () => {
  it('adds the hours to now', () => {
    expect(expiryFor(NOW, 2)).toEqual(new Date(NOW.getTime() + 2 * HOUR_MS));
  });

  it.each([0, 721, 1.5])('refuses %s hours', (hours) => {
    expect(() => expiryFor(NOW, hours)).toThrow(/hours/);
  });
});

describe('invite code', () => {
  it('is 22 base64url characters from 16 random bytes, hashed with SHA-256, hinted by its first 4', () => {
    const bytes = Buffer.alloc(16, 255);
    let asked = 0;
    const generated = generateInviteCode((size) => {
      asked = size;
      return bytes;
    });

    expect(asked).toBe(16);
    expect(generated.code).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(generated.codeHint).toBe(generated.code.slice(0, 4));
    expect(generated.codeHash).toEqual(hashInviteCode(generated.code));
    expect(generated.codeHash).toHaveLength(32);
  });
});
