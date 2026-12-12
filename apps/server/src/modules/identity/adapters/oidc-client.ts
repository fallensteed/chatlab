import { createRemoteJWKSet, jwtVerify } from 'jose';
import * as openid from 'openid-client';
import { z } from 'zod';
import { ApiError } from '../../../http/errors';
import type { ExchangeResult, ExpectedCallback, OidcClient } from '../domain/ports';

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]']);
const CODE_CHALLENGE_METHOD = 'S256';
const SCOPE = 'openid profile email';

export interface OidcClientOptions {
  issuer: string;
  clientId: string;
  /** Absent for a public client. */
  clientSecret: string | undefined;
  /** The exact callback URL registered at the issuer. */
  redirectUri: string;
}

/** Raised at start-up when the issuer URL is not HTTPS and not a loopback host. */
export class InsecureIssuerError extends Error {
  constructor() {
    super('OIDC_ISSUER must use https, except for a loopback host');
    this.name = 'InsecureIssuerError';
  }
}

interface VerifiedClaims extends Record<string, unknown> {
  sub: string;
  iss: string;
}

type KeySet = ReturnType<typeof createRemoteJWKSet>;
interface Discovery {
  configuration: openid.Configuration;
  keys: KeySet;
}

const isLoopbackHttp = (url: URL): boolean =>
  url.protocol === 'http:' && LOOPBACK_HOSTS.has(url.hostname);

/** Network and discovery failures blame the issuer; everything else means the response did not verify. */
function failureOf(error: unknown): ExchangeResult {
  const isIssuerUnreachable = error instanceof ApiError || error instanceof TypeError;
  return { ok: false, reason: isIssuerUnreachable ? 'issuer_error' : 'token_invalid' };
}

class OpenIdConnectClient implements OidcClient {
  private discovered: Discovery | undefined;

  constructor(
    private readonly options: OidcClientOptions,
    private readonly issuer: URL,
  ) {}

  async authorizationUrl(state: string, nonce: string, codeChallenge: string): Promise<URL> {
    const { configuration } = await this.discovery();
    return openid.buildAuthorizationUrl(configuration, {
      redirect_uri: this.options.redirectUri,
      response_type: 'code',
      scope: SCOPE,
      state,
      nonce,
      code_challenge: codeChallenge,
      code_challenge_method: CODE_CHALLENGE_METHOD,
    });
  }

  async exchange(
    callbackQuery: Record<string, string | undefined>,
    expected: ExpectedCallback,
  ): Promise<ExchangeResult> {
    if (callbackQuery.error !== undefined) return { ok: false, reason: 'issuer_error' };
    try {
      const discovery = await this.discovery();
      const { configuration } = discovery;
      const tokens = await openid.authorizationCodeGrant(
        configuration,
        this.callbackUrl(callbackQuery),
        {
          pkceCodeVerifier: expected.codeVerifier,
          expectedState: expected.state,
          expectedNonce: expected.nonce,
          idTokenExpected: true,
        },
      );
      const claims = await this.verifiedClaims(discovery, tokens.id_token);
      return { ok: true, subject: claims.sub, issuer: claims.iss, claims };
    } catch (error) {
      return failureOf(error);
    }
  }

  private callbackUrl(callbackQuery: Record<string, string | undefined>): URL {
    const url = new URL(this.options.redirectUri);
    for (const [key, value] of Object.entries(callbackQuery)) {
      if (value !== undefined) url.searchParams.set(key, value);
    }
    return url;
  }

  /** Cached after the first success; a failed attempt is retried by the next call. */
  private async discovery(): Promise<Discovery> {
    if (this.discovered) return this.discovered;
    try {
      const configuration = await this.discover();
      const { jwks_uri: jwksUri } = configuration.serverMetadata();
      if (jwksUri === undefined) throw new Error('Issuer publishes no JWKS');
      this.discovered = { configuration, keys: createRemoteJWKSet(new URL(jwksUri)) };
      return this.discovered;
    } catch {
      throw new ApiError('UNAVAILABLE', 'Identity provider unavailable');
    }
  }

  private discover(): Promise<openid.Configuration> {
    const { clientId, clientSecret } = this.options;
    const authentication =
      clientSecret === undefined ? openid.None() : openid.ClientSecretBasic(clientSecret);
    // eslint-disable-next-line @typescript-eslint/no-deprecated, sonarjs/deprecation -- openid-client's only switch for the loopback http issuer of ADR-017
    const insecure = isLoopbackHttp(this.issuer) ? { execute: [openid.allowInsecureRequests] } : {};
    return openid.discovery(this.issuer, clientId, undefined, authentication, insecure);
  }

  /** openid-client skips the signature check for tokens from the token endpoint; this one does not. */
  private async verifiedClaims(
    { configuration, keys }: Discovery,
    idToken: string | undefined,
  ): Promise<VerifiedClaims> {
    const { issuer } = configuration.serverMetadata();
    const { payload } = await jwtVerify(z.string().parse(idToken), keys, {
      issuer,
      audience: this.options.clientId,
    });
    return { ...payload, sub: z.string().parse(payload.sub), iss: issuer };
  }
}

/** Creates the OpenID Connect client; refuses an issuer that is neither https nor loopback http. */
export function createOidcClient(options: OidcClientOptions): OidcClient {
  const issuer = new URL(options.issuer);
  if (issuer.protocol !== 'https:' && !isLoopbackHttp(issuer)) throw new InsecureIssuerError();
  return new OpenIdConnectClient(options, issuer);
}
