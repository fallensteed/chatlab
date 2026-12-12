import { describe, expect, it } from 'vitest';
import type { MembershipState } from '../../../src/modules/servers/domain/authorize';
import {
  nextMembershipState,
  type MembershipTrigger,
} from '../../../src/modules/servers/domain/membership';

type From = MembershipState | null;

const ALLOWED: [From, MembershipTrigger, MembershipState][] = [
  [null, 'join', 'active'],
  ['left', 'join', 'active'],
  ['removed', 'join', 'active'],
  ['active', 'updateRole', 'active'],
  ['active', 'leave', 'left'],
  ['active', 'remove', 'removed'],
  ['active', 'ban', 'banned'],
  ['left', 'ban', 'banned'],
  ['removed', 'ban', 'banned'],
  ['banned', 'unban', 'removed'],
];

const REFUSED: [From, MembershipTrigger][] = [
  ['active', 'join'],
  ['banned', 'join'],
  [null, 'leave'],
  ['left', 'leave'],
  ['removed', 'remove'],
  ['banned', 'remove'],
  [null, 'ban'],
  ['banned', 'ban'],
  ['left', 'updateRole'],
  ['active', 'unban'],
];

describe('membership transitions', () => {
  it.each(ALLOWED)('moves %s to the target state on %s', (from, trigger, to) => {
    expect(nextMembershipState(from, trigger)).toBe(to);
  });

  it.each(REFUSED)('refuses %s on %s', (from, trigger) => {
    expect(nextMembershipState(from, trigger)).toBeNull();
  });
});
