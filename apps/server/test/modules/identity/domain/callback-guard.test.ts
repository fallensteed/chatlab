import { describe, expect, it } from 'vitest';
import {
  checkCallback,
  type CallbackFacts,
} from '../../../../src/modules/identity/domain/callback-guard';

const now = new Date('2026-01-10T12:00:00Z');
const goodFacts: CallbackFacts = {
  attempt: { expiresAt: new Date(now.getTime() + 1000) },
  bindingMatches: true,
  issuerError: false,
  tokenValid: true,
  userStatus: 'active',
};

describe('checkCallback', () => {
  it('passes a good callback', () => {
    expect(checkCallback(goodFacts, now)).toEqual({ ok: true });
  });

  it.each<[string, Partial<CallbackFacts>, string]>([
    ['no attempt', { attempt: null }, 'attempt_unknown'],
    ['attempt expired', { attempt: { expiresAt: now } }, 'attempt_expired'],
    ['binding differs', { bindingMatches: false }, 'binding_mismatch'],
    ['issuer error', { issuerError: true }, 'issuer_error'],
    ['token invalid', { tokenValid: false }, 'token_invalid'],
    ['user disabled', { userStatus: 'disabled' }, 'user_disabled'],
  ])('%s -> %s', (_name, change, reason) => {
    expect(checkCallback({ ...goodFacts, ...change }, now)).toEqual({ ok: false, reason });
  });

  it('reports the earliest failing check first', () => {
    const facts = { ...goodFacts, bindingMatches: false, tokenValid: false };
    expect(checkCallback(facts, now)).toEqual({ ok: false, reason: 'binding_mismatch' });
  });
});
