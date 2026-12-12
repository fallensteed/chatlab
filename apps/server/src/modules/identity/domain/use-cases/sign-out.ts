import type { RequestOrigin, RunInTransaction, SessionPolicy } from '../ports';

export interface SignOutDependencies {
  inTransaction: RunInTransaction;
  policy: SessionPolicy;
}

export interface SignOutInput extends RequestOrigin {
  sessionId: string;
  userId: string;
}

/** Revokes the caller's own session and audits it. */
export async function signOut(deps: SignOutDependencies, input: SignOutInput): Promise<void> {
  const now = deps.policy.now();
  await deps.inTransaction(async (tx) => {
    await tx.sessions.end(input.sessionId, 'revoked', now);
    await tx.recordAudit({
      at: now,
      actorId: input.userId,
      action: 'auth.signout',
      targetType: 'session',
      targetId: input.sessionId,
      requestId: input.requestId,
      sourceAddress: input.sourceAddress,
    });
    await tx.publish({
      scope: 'user',
      type: 'sessionRevoked',
      userId: input.userId,
      sessionId: input.sessionId,
      reason: 'signedOut',
    });
  });
}
