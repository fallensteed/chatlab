import { createHash, randomBytes } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { exportJWK, generateKeyPair, SignJWT, type JWK, type CryptoKey } from 'jose';

export const MOCK_CLIENT_ID = 'chatlab-test';
export const MOCK_CLIENT_SECRET = 'mock-client-secret';
const ALGORITHM = 'RS256';
const KEY_ID = 'mock-key';
const TOKEN_LIFETIME_SECONDS = 300;
const EXPIRED_SECONDS_AGO = 3600;

/** Per-test switches that make the issuer misbehave. */
export interface MockIssuerKnobs {
  wrongNonce: boolean;
  wrongAudience: boolean;
  wrongIssuer: boolean;
  expiredToken: boolean;
  badSignature: boolean;
  /** Sends `error=access_denied` from the authorize endpoint. */
  authorizeError: boolean;
  /** Answers discovery with 503. */
  discoveryDown: boolean;
  /** Leaves `jwks_uri` out of the discovery document. */
  omitJwksUri: boolean;
  /** Answers the token request without an ID token. */
  omitIdToken: boolean;
  /** Signs an ID token that has no `sub` claim. */
  omitSubject: boolean;
}

/** Every knob off: a well-behaved issuer. */
export const wellBehavedKnobs = (): MockIssuerKnobs => ({
  wrongNonce: false,
  wrongAudience: false,
  wrongIssuer: false,
  expiredToken: false,
  badSignature: false,
  authorizeError: false,
  discoveryDown: false,
  omitJwksUri: false,
  omitIdToken: false,
  omitSubject: false,
});

export interface MockIssuer {
  issuer: string;
  knobs: MockIssuerKnobs;
  subject: string;
  claims: Record<string, unknown>;
  close(): Promise<void>;
}

interface IssuedCode {
  nonce: string;
  codeChallenge: string;
}

const sha256Base64Url = (text: string): string =>
  createHash('sha256').update(text).digest('base64url');

function sendJson(response: ServerResponse, status: number, body: unknown): void {
  response.writeHead(status, { 'content-type': 'application/json' });
  response.end(JSON.stringify(body));
}

async function readForm(request: IncomingMessage): Promise<URLSearchParams> {
  request.setEncoding('utf8');
  let body = '';
  for await (const chunk of request) body += String(chunk);
  return new URLSearchParams(body);
}

/** Clients form-encode the id and secret before base64 (RFC 6749 2.3.1), so decode them again. */
function hasValidClientSecret(request: IncomingMessage): boolean {
  const [scheme, encoded = ''] = (request.headers.authorization ?? '').split(' ');
  const [id = '', secret = ''] = Buffer.from(encoded, 'base64').toString().split(':');
  return (
    scheme === 'Basic' &&
    decodeURIComponent(id) === MOCK_CLIENT_ID &&
    decodeURIComponent(secret) === MOCK_CLIENT_SECRET
  );
}

const DISCOVERY_PATH = '/.well-known/openid-configuration';

function discoveryDocument(issuer: string): Record<string, unknown> {
  return {
    issuer,
    authorization_endpoint: `${issuer}/authorize`,
    token_endpoint: `${issuer}/token`,
    jwks_uri: `${issuer}/jwks`,
    response_types_supported: ['code'],
    subject_types_supported: ['public'],
    id_token_signing_alg_values_supported: [ALGORITHM],
    token_endpoint_auth_methods_supported: ['client_secret_basic'],
    code_challenge_methods_supported: ['S256'],
  };
}

/** A minimal OIDC provider: the pieces are methods so each stays short. */
class MockIssuerServer implements MockIssuer {
  issuer = '';
  subject = 'subject-1';
  claims: Record<string, unknown> = { name: 'Ada Lovelace', email: 'ada@example.test' };
  knobs: MockIssuerKnobs = wellBehavedKnobs();
  private readonly codes = new Map<string, IssuedCode>();
  private readonly server: Server = createServer((request, response) => {
    void this.route(request, response);
  });

  constructor(
    private readonly signingKey: CryptoKey,
    private readonly unrelatedKey: CryptoKey,
    private readonly publicJwk: JWK,
  ) {}

  async listen(): Promise<void> {
    await new Promise<void>((resolve) => this.server.listen(0, '127.0.0.1', resolve));
    const address = this.server.address();
    if (address === null || typeof address === 'string') throw new Error('mock issuer has no port');
    this.issuer = `http://127.0.0.1:${String(address.port)}`;
  }

  close(): Promise<void> {
    return new Promise<void>((resolve) => {
      this.server.close(() => {
        resolve();
      });
      this.server.closeAllConnections();
    });
  }

  private async route(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const url = new URL(request.url ?? '/', this.issuer);
    if (url.pathname === DISCOVERY_PATH) {
      const unavailable = this.knobs.discoveryDown;
      sendJson(response, unavailable ? 503 : 200, unavailable ? {} : this.discoveryDocument());
    } else if (url.pathname === '/jwks') {
      sendJson(response, 200, { keys: [this.publicJwk] });
    } else if (url.pathname === '/authorize') {
      this.authorize(url, response);
    } else if (url.pathname === '/token') {
      await this.token(request, response);
    } else {
      sendJson(response, 404, { error: 'not_found' });
    }
  }

  private discoveryDocument(): Record<string, unknown> {
    const { jwks_uri: jwksUri, ...rest } = discoveryDocument(this.issuer);
    return this.knobs.omitJwksUri ? rest : { ...rest, jwks_uri: jwksUri };
  }

  private authorize(url: URL, response: ServerResponse): void {
    const redirect = new URL(url.searchParams.get('redirect_uri') ?? '');
    redirect.searchParams.set('state', url.searchParams.get('state') ?? '');
    if (this.knobs.authorizeError) {
      redirect.searchParams.set('error', 'access_denied');
    } else {
      const code = randomBytes(16).toString('base64url');
      this.codes.set(code, {
        nonce: url.searchParams.get('nonce') ?? '',
        codeChallenge: url.searchParams.get('code_challenge') ?? '',
      });
      redirect.searchParams.set('code', code);
    }
    response.writeHead(302, { location: redirect.toString() });
    response.end();
  }

  private async token(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const form = await readForm(request);
    const code = form.get('code') ?? '';
    const issued = this.codes.get(code);
    const verifierMatches =
      issued !== undefined &&
      sha256Base64Url(form.get('code_verifier') ?? '') === issued.codeChallenge;
    if (issued === undefined || !verifierMatches || !hasValidClientSecret(request)) {
      sendJson(response, 400, { error: 'invalid_grant' });
      return;
    }
    this.codes.delete(code);
    const idToken = await this.signIdToken(issued.nonce);
    const tokens = { access_token: 'mock-access-token', token_type: 'Bearer' };
    sendJson(response, 200, this.knobs.omitIdToken ? tokens : { ...tokens, id_token: idToken });
  }

  private signIdToken(nonce: string): Promise<string> {
    const { knobs } = this;
    const now = Math.floor(Date.now() / 1000);
    const expiresAt = knobs.expiredToken ? now - EXPIRED_SECONDS_AGO : now + TOKEN_LIFETIME_SECONDS;
    const jwt = new SignJWT({ ...this.claims, nonce: knobs.wrongNonce ? 'other-nonce' : nonce })
      .setProtectedHeader({ alg: ALGORITHM, kid: KEY_ID })
      .setIssuer(knobs.wrongIssuer ? 'https://other-issuer.example' : this.issuer)
      .setAudience(knobs.wrongAudience ? 'another-client' : MOCK_CLIENT_ID)
      .setIssuedAt(expiresAt - TOKEN_LIFETIME_SECONDS)
      .setExpirationTime(expiresAt);
    if (!knobs.omitSubject) jwt.setSubject(this.subject);
    return jwt.sign(knobs.badSignature ? this.unrelatedKey : this.signingKey);
  }
}

/** Starts a minimal OIDC provider on an ephemeral loopback port. */
export async function startMockIssuer(): Promise<MockIssuer> {
  const signing = await generateKeyPair(ALGORITHM);
  const unrelated = await generateKeyPair(ALGORITHM);
  const publicJwk: JWK = {
    ...(await exportJWK(signing.publicKey)),
    kid: KEY_ID,
    alg: ALGORITHM,
    use: 'sig',
  };
  const mock = new MockIssuerServer(signing.privateKey, unrelated.privateKey, publicJwk);
  await mock.listen();
  return mock;
}
