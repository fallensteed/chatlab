import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { PUBLIC_ORIGIN, closeTestApps, testApp, testConfig } from '../support/app';

const INDEX_HTML = '<!doctype html><title>Chatlab</title>';
const HTML = { accept: 'text/html' };
const SECRET = 'outside the web root';
let sandbox: string;
let webRoot: string;

beforeAll(() => {
  sandbox = mkdtempSync(join(tmpdir(), 'chatlab-web-'));
  webRoot = join(sandbox, 'web');
  mkdirSync(join(webRoot, 'assets'), { recursive: true });
  writeFileSync(join(webRoot, 'index.html'), INDEX_HTML);
  writeFileSync(join(webRoot, 'assets', 'app-3f9a1c.js'), 'console.log(1);');
  writeFileSync(join(webRoot, 'assets', 'app-3f9a1c.css'), 'body{}');
  writeFileSync(join(webRoot, 'assets', 'font.woff2'), 'f');
  writeFileSync(join(webRoot, 'assets', 'blob.unknown'), 'b');
  writeFileSync(join(sandbox, 'secret.txt'), SECRET);
});
afterAll(() => {
  rmSync(sandbox, { recursive: true, force: true });
});
afterEach(closeTestApps);

const appWithWeb = () => testApp({ config: testConfig({ webRoot }) });

describe('web assets', () => {
  it('serves a hashed asset as immutable for a year', async () => {
    const response = await (await appWithWeb()).inject({ url: '/assets/app-3f9a1c.js' });

    expect(response.statusCode).toBe(200);
    expect(response.body).toBe('console.log(1);');
    expect(response.headers['cache-control']).toBe('public, max-age=31536000, immutable');
    expect(response.headers['content-type']).toMatch(/^text\/javascript/);
  });

  it.each([
    ['/assets/app-3f9a1c.css', /^text\/css/],
    ['/assets/font.woff2', /^font\/woff2/],
    ['/assets/blob.unknown', /^application\/octet-stream/],
  ])('labels %s with a matching content type', async (url, type) => {
    const response = await (await appWithWeb()).inject({ url });

    expect(response.headers['content-type']).toMatch(type);
  });

  it('answers HEAD for an asset without a body', async () => {
    const response = await (
      await appWithWeb()
    ).inject({
      method: 'HEAD',
      url: '/assets/app-3f9a1c.js',
    });

    expect(response.statusCode).toBe(200);
    expect(response.body).toBe('');
  });

  it('returns index.html for an unknown HTML path, uncached, with the security headers', async () => {
    const response = await (
      await appWithWeb()
    ).inject({ url: '/servers/abc/channels', headers: HTML });

    expect(response.statusCode).toBe(200);
    expect(response.body).toBe(INDEX_HTML);
    expect(response.headers['content-type']).toMatch(/^text\/html/);
    expect(response.headers['cache-control']).toBe('no-cache');
    expect(response.headers['content-security-policy']).toContain("default-src 'self'");
  });

  it('serves index.html at the root', async () => {
    const response = await (await appWithWeb()).inject({ url: '/', headers: HTML });

    expect(response.body).toBe(INDEX_HTML);
  });

  it('keeps unknown API paths a JSON NOT_FOUND even for a browser', async () => {
    const response = await (await appWithWeb()).inject({ url: '/api/unknown', headers: HTML });

    expect(response.statusCode).toBe(404);
    expect(response.json()).toMatchObject({ error: { code: 'NOT_FOUND' } });
  });

  it('answers a missing asset and a non-HTML unknown path with a JSON 404', async () => {
    const app = await appWithWeb();

    const missingAsset = await app.inject({ url: '/assets/missing.js', headers: HTML });
    const nonHtml = await app.inject({ url: '/anything', headers: { accept: 'application/json' } });

    expect(missingAsset.statusCode).toBe(404);
    expect(nonHtml.statusCode).toBe(404);
    expect(nonHtml.json()).toMatchObject({ error: { code: 'NOT_FOUND' } });
  });

  it('answers a request that states no Accept preference with the JSON 404', async () => {
    const response = await (await appWithWeb()).inject({ url: '/somewhere' });

    expect(response.statusCode).toBe(404);
  });

  it('does not answer POST on a web path with index.html', async () => {
    const response = await (
      await appWithWeb()
    ).inject({
      method: 'POST',
      url: '/somewhere',
      headers: { origin: PUBLIC_ORIGIN },
    });

    expect(response.statusCode).toBe(404);
    expect(response.body).not.toContain('Chatlab');
  });

  it('leaves healthz and readyz unchanged', async () => {
    const app = await appWithWeb();

    const health = await app.inject({ url: '/healthz', headers: HTML });
    const ready = await app.inject({ url: '/readyz', headers: HTML });

    expect(health.json()).toEqual({ status: 'ok' });
    expect(ready.json()).toEqual({ status: 'ok' });
  });

  it.each([
    '/assets/..%2F..%2Fsecret.txt',
    '/assets/%2e%2e%2F%2e%2e%2Fsecret.txt',
    '/..%2Fsecret.txt',
    '/%2e%2e%2Fsecret.txt',
  ])('answers 404 for the path %s that escapes the web root', async (url) => {
    const response = await (await appWithWeb()).inject({ url, headers: HTML });

    expect(response.statusCode).toBe(404);
    expect(response.body).not.toContain(SECRET);
    expect(response.body).not.toContain('Chatlab');
  });

  it.each(['/assets/../../secret.txt', '/assets/%2e%2e/%2e%2e/secret.txt'])(
    'never serves a file outside the web root for the dot-segment path %s',
    async (url) => {
      const response = await (await appWithWeb()).inject({ url, headers: HTML });

      expect(response.body).not.toContain(SECRET);
    },
  );

  it('registers no static route without WEB_ROOT', async () => {
    const app = await testApp();

    const asset = await app.inject({ url: '/assets/app-3f9a1c.js' });
    const page = await app.inject({ url: '/', headers: HTML });

    expect(asset.statusCode).toBe(404);
    expect(page.statusCode).toBe(404);
    expect(page.json()).toMatchObject({ error: { code: 'NOT_FOUND' } });
  });
});
