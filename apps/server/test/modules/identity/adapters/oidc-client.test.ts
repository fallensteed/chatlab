import { createHash } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ApiError } from '../../../../src/http/errors';
import {
  createOidcClient,
  InsecureIssuerError,
} from '../../../../src/modules/identity/adapters/oidc-client';
import type { OidcClient } from '../../../../src/modules/identity/domain/ports';
import {
  MOCK_CLIENT_ID,
  MOCK_CLIENT_SECRET,
  startMockIssuer,
  wellBehavedKnobs,
  type MockIssuer,
} from '../../../support/mock-issuer';

const REDIRECT_URI = 'http://127.0.0.1:15173/api/auth/callback';
const attempt = {
  state: 'state-value',
  nonce: 'nonce-value',
  codeVerifier: 'verifier-value-with-enough-length-0123456789abcdef',
};
const challengeFor = (verifier: string): string =>
  createHash('sha256').update(verifier).digest('base64url');

let mock: MockIssuer;
let client: OidcClient;

beforeAll(async () => {
  mock = await startMockIssuer();
  client = createOidcClient({
    issuer: mock.issuer,
    clientId: MOCK_CLIENT_ID,
    clientSecret: MOCK_CLIENT_SECRET,
    redirectUri: REDIRECT_URI,
  });
});
afterAll(() => mock.close());
beforeEach(() => {
  Object.assign(mock.knobs, wellBehavedKnobs());
});

/** Plays the browser: follows the authorize redirect and returns the callback query. */
async function authorizeAndGetCallbackQuery(
  codeChallenge: string,
): Promise<Record<string, string>> {
  const url = await client.authorizationUrl(attempt.state, attempt.nonce, codeChallenge);
  const response = await fetch(url, { redirect: 'manual' });
  const location = response.headers.get('location') ?? '';
  return Object.fromEntries(new URL(location).searchParams);
}

describe('authorizationUrl', () => {
  it('asks for a code with S256 and the exact configured redirect URI', async () => {
    const url = await client.authorizationUrl('s', 'n', 'challenge');

    expect(url.origin + url.pathname).toBe(`${mock.issuer}/authorize`);
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      response_type: 'code',
      client_id: MOCK_CLIENT_ID,
      redirect_uri: REDIRECT_URI,
      state: 's',
      nonce: 'n',
      code_challenge: 'challenge',
      code_challenge_method: 'S256',
    });
  });

  it('reports UNAVAILABLE while the issuer is down and recovers on the next call', async () => {
    const fresh = createOidcClient({
      issuer: mock.issuer,
      clientId: MOCK_CLIENT_ID,
      clientSecret: undefined,
      redirectUri: REDIRECT_URI,
    });
    mock.knobs.discoveryDown = true;

    await expect(fresh.authorizationUrl('s', 'n', 'c')).rejects.toMatchObject({
      code: 'UNAVAILABLE',
    });
    await expect(fresh.authorizationUrl('s', 'n', 'c')).rejects.toBeInstanceOf(ApiError);

    mock.knobs.discoveryDown = false;
    const url = await fresh.authorizationUrl('s', 'n', 'c');
    mock.knobs.discoveryDown = true;
    await expect(fresh.authorizationUrl('s', 'n', 'c')).resolves.toBeInstanceOf(URL);
    expect(url.searchParams.get('client_id')).toBe(MOCK_CLIENT_ID);
  });
});

describe('exchange', () => {
  it('returns the verified subject, issuer and claims for a valid code', async () => {
    const query = await authorizeAndGetCallbackQuery(challengeFor(attempt.codeVerifier));

    const result = await client.exchange(query, attempt);

    expect(result).toMatchObject({
      ok: true,
      subject: mock.subject,
      issuer: mock.issuer,
      claims: { name: 'Ada Lovelace', email: 'ada@example.test' },
    });
  });

  it.each([
    ['wrong nonce', 'wrongNonce'],
    ['wrong audience', 'wrongAudience'],
    ['wrong issuer', 'wrongIssuer'],
    ['expired token', 'expiredToken'],
    ['bad signature', 'badSignature'],
  ] as const)('reports token_invalid for %s', async (_label, knob) => {
    mock.knobs[knob] = true;
    const query = await authorizeAndGetCallbackQuery(challengeFor(attempt.codeVerifier));

    const result = await client.exchange(query, attempt);

    expect(result).toEqual({ ok: false, reason: 'token_invalid' });
  });

  it('reports token_invalid when the PKCE verifier does not match', async () => {
    const query = await authorizeAndGetCallbackQuery(challengeFor('some-other-verifier'));

    const result = await client.exchange(query, attempt);

    expect(result).toEqual({ ok: false, reason: 'token_invalid' });
  });

  it.each([
    ['no ID token', 'omitIdToken'],
    ['an ID token without a subject', 'omitSubject'],
  ] as const)('reports token_invalid for a token response with %s', async (_label, knob) => {
    mock.knobs[knob] = true;
    const query = await authorizeAndGetCallbackQuery(challengeFor(attempt.codeVerifier));

    const result = await client.exchange(query, attempt);

    expect(result).toEqual({ ok: false, reason: 'token_invalid' });
  });

  it('ignores callback query keys that carry no value', async () => {
    const query = await authorizeAndGetCallbackQuery(challengeFor(attempt.codeVerifier));

    const result = await client.exchange({ ...query, session_state: undefined }, attempt);

    expect(result.ok).toBe(true);
  });

  it('reports token_invalid when the returned state is not the expected one', async () => {
    const query = await authorizeAndGetCallbackQuery(challengeFor(attempt.codeVerifier));

    const result = await client.exchange({ ...query, state: 'tampered' }, attempt);

    expect(result).toEqual({ ok: false, reason: 'token_invalid' });
  });

  it('reports issuer_error when the issuer sends an error parameter', async () => {
    mock.knobs.authorizeError = true;
    const query = await authorizeAndGetCallbackQuery(challengeFor(attempt.codeVerifier));

    const result = await client.exchange(query, attempt);

    expect(result).toEqual({ ok: false, reason: 'issuer_error' });
  });

  it('reports issuer_error instead of throwing when the issuer is unreachable', async () => {
    const unreachable = createOidcClient({
      issuer: 'http://127.0.0.1:1',
      clientId: MOCK_CLIENT_ID,
      clientSecret: undefined,
      redirectUri: REDIRECT_URI,
    });

    const result = await unreachable.exchange({ code: 'c', state: attempt.state }, attempt);

    expect(result).toEqual({ ok: false, reason: 'issuer_error' });
  });
});

describe('discovery that cannot be used', () => {
  it('is UNAVAILABLE when the issuer publishes no JWKS', async () => {
    mock.knobs.omitJwksUri = true;
    const noKeys = createOidcClient({
      issuer: mock.issuer,
      clientId: MOCK_CLIENT_ID,
      clientSecret: undefined,
      redirectUri: REDIRECT_URI,
    });

    await expect(noKeys.authorizationUrl('s', 'n', 'c')).rejects.toMatchObject({
      code: 'UNAVAILABLE',
    });
  });

  it('is UNAVAILABLE for an https issuer that cannot be reached', async () => {
    const unreachable = createOidcClient({
      issuer: 'https://127.0.0.1:1',
      clientId: MOCK_CLIENT_ID,
      clientSecret: undefined,
      redirectUri: REDIRECT_URI,
    });

    await expect(unreachable.authorizationUrl('s', 'n', 'c')).rejects.toMatchObject({
      code: 'UNAVAILABLE',
    });
  });
});

describe('start-up checks', () => {
  it('refuses an http issuer on a non-loopback host', () => {
    expect(() =>
      createOidcClient({
        issuer: 'http://idp.example.com',
        clientId: 'c',
        clientSecret: undefined,
        redirectUri: REDIRECT_URI,
      }),
    ).toThrow(InsecureIssuerError);
  });

  it('accepts an https issuer', () => {
    expect(() =>
      createOidcClient({
        issuer: 'https://idp.example.com',
        clientId: 'c',
        clientSecret: undefined,
        redirectUri: REDIRECT_URI,
      }),
    ).not.toThrow();
  });
});
