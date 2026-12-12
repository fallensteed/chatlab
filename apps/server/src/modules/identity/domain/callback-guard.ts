export type CallbackFailureReason =
  | 'attempt_unknown'
  | 'attempt_expired'
  | 'binding_mismatch'
  | 'issuer_error'
  | 'token_invalid'
  | 'user_disabled';

export type CallbackVerdict = { ok: true } | { ok: false; reason: CallbackFailureReason };

export interface CallbackFacts {
  attempt: { expiresAt: Date } | null;
  bindingMatches: boolean;
  issuerError: boolean;
  tokenValid: boolean;
  /** Null when the user has not signed in before. */
  userStatus: 'active' | 'disabled' | null;
}

const failure = (reason: CallbackFailureReason): CallbackVerdict => ({ ok: false, reason });

/** Decides whether a callback may sign the user in; reports the first failing check. */
export function checkCallback(facts: CallbackFacts, now: Date): CallbackVerdict {
  if (facts.attempt === null) return failure('attempt_unknown');
  if (now >= facts.attempt.expiresAt) return failure('attempt_expired');
  if (!facts.bindingMatches) return failure('binding_mismatch');
  if (facts.issuerError) return failure('issuer_error');
  if (!facts.tokenValid) return failure('token_invalid');
  if (facts.userStatus === 'disabled') return failure('user_disabled');
  return { ok: true };
}
