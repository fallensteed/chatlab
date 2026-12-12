import type { CallbackFailureReason } from './callback-guard';

/** What the sign-in attempt stored before redirecting; the callback must match it. */
export interface ExpectedCallback {
  state: string;
  nonce: string;
  codeVerifier: string;
}

export type ExchangeFailureReason = Extract<
  CallbackFailureReason,
  'token_invalid' | 'issuer_error'
>;

export type ExchangeResult =
  | { ok: true; subject: string; issuer: string; claims: Record<string, unknown> }
  | { ok: false; reason: ExchangeFailureReason };

/** The identity provider as the sign-in flow sees it. */
export interface OidcClient {
  /** Rejects with ApiError UNAVAILABLE when the issuer cannot be reached. */
  authorizationUrl(state: string, nonce: string, codeChallenge: string): Promise<URL>;
  /** Verifies the callback and ID token; reports failures instead of throwing. */
  exchange(
    callbackQuery: Record<string, string | undefined>,
    expected: ExpectedCallback,
  ): Promise<ExchangeResult>;
}
