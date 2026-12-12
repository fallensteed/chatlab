import { isAppAdmin, type AppAdminConfig } from '../app-admin';
import type { RequestOrigin, RunInTransaction, SessionPolicy, SessionTokens } from '../ports';
import { profileFromClaims } from '../profile';
import { newSessionExpiries } from '../session-timing';

export interface SignInDependencies {
  inTransaction: RunInTransaction;
  tokens: SessionTokens;
  policy: SessionPolicy;
  appAdmin: AppAdminConfig;
}

export interface SignInInput extends RequestOrigin {
  issuer: string;
  subject: string;
  claims: Record<string, unknown>;
  /** The session cookie that came with the request, if any; it is ended (fixation). */
  currentToken?: string;
}

export type SignInResult = { ok: true; token: string } | { ok: false; reason: 'user_disabled' };

/** Upserts the user, rotates the session and audits the sign-in in one transaction. */
export async function signInUser(
  deps: SignInDependencies,
  input: SignInInput,
): Promise<SignInResult> {
  const now = deps.policy.now();
  return deps.inTransaction(async (tx) => {
    const user = await tx.users.upsert(
      {
        issuer: input.issuer,
        subject: input.subject,
        ...profileFromClaims(input.claims),
        isAppAdmin: isAppAdmin(deps.appAdmin, input.subject, input.claims),
      },
      now,
    );
    if (user.status === 'disabled') return { ok: false, reason: 'user_disabled' };

    if (input.currentToken !== undefined) {
      const previous = await tx.sessions.findByTokenHash(deps.tokens.hash(input.currentToken));
      if (previous) await tx.sessions.end(previous.id, 'revoked', now);
    }
    const token = deps.tokens.generate();
    await tx.sessions.create({
      userId: user.id,
      tokenHash: deps.tokens.hash(token),
      now,
      ...newSessionExpiries(now, deps.policy.timeouts),
    });
    await tx.recordAudit({
      at: now,
      actorId: user.id,
      action: 'auth.signin.succeeded',
      targetType: 'user',
      targetId: user.id,
      requestId: input.requestId,
      sourceAddress: input.sourceAddress,
    });
    return { ok: true, token };
  });
}
