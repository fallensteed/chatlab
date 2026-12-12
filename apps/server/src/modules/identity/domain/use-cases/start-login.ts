import { resolveReturnPath } from '../return-path';
import type { LoginAttemptRepo, OidcClient, SessionPolicy, SessionTokens } from '../ports';

export const LOGIN_ATTEMPT_LIFETIME_MS = 10 * 60 * 1000;

export interface StartLoginDependencies {
  attempts: LoginAttemptRepo;
  oidc: OidcClient;
  tokens: SessionTokens;
  policy: SessionPolicy;
}

export interface StartLoginResult {
  /** Where to send the browser: the issuer's authorization endpoint. */
  issuerUrl: URL;
  /** Secret for the binding cookie; only its hash is stored. */
  bindingToken: string;
}

/** Stores a new login attempt and builds the issuer URL that continues it. */
export async function startLogin(
  deps: StartLoginDependencies,
  requestedReturnTo: unknown,
): Promise<StartLoginResult> {
  const { tokens } = deps;
  const state = tokens.generate();
  const nonce = tokens.generate();
  const codeVerifier = tokens.generate();
  const bindingToken = tokens.generate();
  const codeChallenge = tokens.hash(codeVerifier).toString('base64url');

  const issuerUrl = await deps.oidc.authorizationUrl(state, nonce, codeChallenge);
  await deps.attempts.create({
    bindingHash: tokens.hash(bindingToken),
    stateHash: tokens.hash(state),
    nonce,
    codeVerifier,
    returnPath: resolveReturnPath(requestedReturnTo),
    expiresAt: new Date(deps.policy.now().getTime() + LOGIN_ATTEMPT_LIFETIME_MS),
  });
  return { issuerUrl, bindingToken };
}
