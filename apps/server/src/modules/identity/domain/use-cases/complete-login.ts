import { checkCallback, type CallbackFailureReason } from '../callback-guard';
import type {
  LoginAttempt,
  LoginAttemptRepo,
  OidcClient,
  RequestOrigin,
  SessionTokens,
} from '../ports';
import { signInUser, type SignInDependencies } from './sign-in-user';

export interface CompleteLoginDependencies extends SignInDependencies {
  attempts: LoginAttemptRepo;
  oidc: OidcClient;
}

export interface CompleteLoginInput extends RequestOrigin {
  /** The callback query after schema validation; empty when it was malformed. */
  callbackQuery: Record<string, string | undefined>;
  /** The binding cookie sent with the callback, if any. */
  bindingToken: string | undefined;
  /** The session cookie sent with the callback, if any; it is ended (fixation). */
  currentToken: string | undefined;
}

export type CompleteLoginResult =
  | { ok: true; sessionToken: string; returnPath: string }
  | { ok: false; reason: CallbackFailureReason };

/** Checks the callback against its stored attempt, signs the user in, and audits any failure. */
export async function completeLogin(
  deps: CompleteLoginDependencies,
  input: CompleteLoginInput,
): Promise<CompleteLoginResult> {
  const result = await tryCompleteLogin(deps, input);
  if (!result.ok) await auditFailure(deps, input, result.reason);
  return result;
}

async function tryCompleteLogin(
  deps: CompleteLoginDependencies,
  input: CompleteLoginInput,
): Promise<CompleteLoginResult> {
  const attempt = await takeAttempt(deps, input.callbackQuery.state);
  if (attempt === null) return { ok: false, reason: 'attempt_unknown' };
  const verdict = checkCallback(
    {
      attempt,
      bindingMatches: isBoundTo(deps.tokens, attempt, input.bindingToken),
      issuerError: false,
      tokenValid: true,
      userStatus: null,
    },
    deps.policy.now(),
  );
  if (!verdict.ok) return verdict;

  const exchange = await deps.oidc.exchange(input.callbackQuery, {
    state: input.callbackQuery.state ?? '',
    nonce: attempt.nonce,
    codeVerifier: attempt.codeVerifier,
  });
  if (!exchange.ok) return exchange;

  const signedIn = await signInUser(deps, {
    issuer: exchange.issuer,
    subject: exchange.subject,
    claims: exchange.claims,
    requestId: input.requestId,
    sourceAddress: input.sourceAddress,
    ...(input.currentToken !== undefined && { currentToken: input.currentToken }),
  });
  if (!signedIn.ok) return signedIn;
  return { ok: true, sessionToken: signedIn.token, returnPath: attempt.returnPath };
}

async function takeAttempt(
  deps: CompleteLoginDependencies,
  state: string | undefined,
): Promise<LoginAttempt | null> {
  if (state === undefined) return null;
  return deps.attempts.take(deps.tokens.hash(state));
}

function isBoundTo(
  tokens: SessionTokens,
  attempt: LoginAttempt | null,
  bindingToken: string | undefined,
): boolean {
  if (attempt === null || bindingToken === undefined) return false;
  return tokens.hash(bindingToken).equals(attempt.bindingHash);
}

async function auditFailure(
  deps: CompleteLoginDependencies,
  input: CompleteLoginInput,
  reason: CallbackFailureReason,
): Promise<void> {
  await deps.inTransaction((tx) =>
    tx.recordAudit({
      at: deps.policy.now(),
      actorId: null,
      action: 'auth.signin.failed',
      targetType: 'login_attempt',
      after: { reason },
      requestId: input.requestId,
      sourceAddress: input.sourceAddress,
    }),
  );
}
