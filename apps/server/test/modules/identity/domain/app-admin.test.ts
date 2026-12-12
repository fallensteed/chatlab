import { describe, expect, it } from 'vitest';
import {
  isAppAdmin,
  type AppAdminConfig,
} from '../../../../src/modules/identity/domain/app-admin';

const claimRule = { subjects: [], claim: 'groups', value: 'chatlab-admin' };
const subjectRule: AppAdminConfig = { subjects: ['sub-1'] };

describe('isAppAdmin', () => {
  it.each<[string, AppAdminConfig, string, Record<string, unknown>, boolean]>([
    ['subject listed', subjectRule, 'sub-1', {}, true],
    ['claim string match', claimRule, 'x', { groups: 'chatlab-admin' }, true],
    ['claim array match', claimRule, 'x', { groups: ['dev', 'chatlab-admin'] }, true],
    ['claim string differs', claimRule, 'x', { groups: 'dev' }, false],
    ['claim array without value', claimRule, 'x', { groups: ['dev'] }, false],
    ['claim of another type', claimRule, 'x', { groups: 7 }, false],
    ['claim absent', claimRule, 'x', {}, false],
    ['subject not listed', subjectRule, 'sub-2', {}, false],
    ['nothing configured', { subjects: [] }, 'sub-1', { groups: 'chatlab-admin' }, false],
  ])('%s -> %s', (_name, config, subject, claims, expected) => {
    expect(isAppAdmin(config, subject, claims)).toBe(expected);
  });

  it('accepts either rule when both are configured', () => {
    const both = { ...claimRule, ...subjectRule };
    expect(isAppAdmin(both, 'sub-1', {})).toBe(true);
    expect(isAppAdmin(both, 'x', { groups: ['chatlab-admin'] })).toBe(true);
  });
});
