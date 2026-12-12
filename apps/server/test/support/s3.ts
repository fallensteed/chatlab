import { createHash, createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';

const S3_ADDRESS = '127.0.0.1:19333'; // ADR-007
const BUCKET = 'chatlab-dev';
const REGION = 'us-east-1';
const SERVICE = 's3';
const ENV_FILE = new URL('../../../../.env.local', import.meta.url);

/** A variable from the environment, else from `.env.local`; never printed. */
export function secret(name: string): string {
  const fromEnv = process.env[name];
  if (fromEnv) return fromEnv;
  const line = readFileSync(ENV_FILE, 'utf8')
    .split('\n')
    .find((entry) => entry.startsWith(`${name}=`));
  if (!line) throw new Error(`${name} is not set; run ./scripts/dev.sh up seaweedfs`);
  return line.slice(name.length + 1);
}

function sha256Hex(data: string | Buffer): string {
  return createHash('sha256').update(data).digest('hex');
}

function hmac(key: string | Buffer, data: string): Buffer {
  return createHmac('sha256', key).update(data).digest();
}

/** Signs a request with AWS Signature V4 (header form) and returns the headers to send. */
function signedHeaders(
  method: string,
  path: string,
  body: Buffer,
  contentType: string | undefined,
): Record<string, string> {
  const now = new Date().toISOString().replace(/[-:]|\.\d{3}/g, '');
  const day = now.slice(0, 8);
  const payloadHash = sha256Hex(body);
  const headers: Record<string, string> = {
    host: S3_ADDRESS,
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': now,
  };
  if (contentType) headers['content-type'] = contentType;
  const names = Object.keys(headers).sort((a, b) => a.localeCompare(b));
  const canonical = [
    method,
    path,
    '',
    ...names.map((name) => `${name}:${headers[name] ?? ''}`),
    '',
    names.join(';'),
    payloadHash,
  ].join('\n');
  const scope = `${day}/${REGION}/${SERVICE}/aws4_request`;
  const toSign = ['AWS4-HMAC-SHA256', now, scope, sha256Hex(canonical)].join('\n');
  const signingKey = [day, REGION, SERVICE, 'aws4_request'].reduce(
    hmac,
    Buffer.from(`AWS4${secret('S3_SECRET_ACCESS_KEY')}`),
  );
  const signature = createHmac('sha256', signingKey).update(toSign).digest('hex');
  headers['authorization'] =
    `AWS4-HMAC-SHA256 Credential=${secret('S3_ACCESS_KEY_ID')}/${scope}, ` +
    `SignedHeaders=${names.join(';')}, Signature=${signature}`;
  return headers;
}

function objectPath(key: string): string {
  return `/${BUCKET}/${key.split('/').map(encodeURIComponent).join('/')}`;
}

/** Stores an object with a signed PUT. */
export async function putObject(key: string, body: Buffer, contentType: string): Promise<Response> {
  const path = objectPath(key);
  return fetch(`http://${S3_ADDRESS}${path}`, {
    method: 'PUT',
    headers: signedHeaders('PUT', path, body, contentType),
    body,
  });
}

/** Asks for an object's metadata with a signed HEAD. */
export async function headObject(key: string): Promise<Response> {
  const path = objectPath(key);
  return fetch(`http://${S3_ADDRESS}${path}`, {
    method: 'HEAD',
    headers: signedHeaders('HEAD', path, Buffer.alloc(0), undefined),
  });
}

/** Reads an object without credentials; the private bucket must refuse it. */
export async function anonymousGet(key: string): Promise<Response> {
  return fetch(`http://${S3_ADDRESS}${objectPath(key)}`);
}
