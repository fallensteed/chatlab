import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { anonymousGet, headObject, putObject } from './s3';

describe('dev object store (SeaweedFS)', () => {
  it('stores a signed PUT and answers HEAD with the stored size and type', async () => {
    const key = `test/${randomUUID()}.txt`;
    const body = Buffer.from('hello object store');

    const put = await putObject(key, body, 'text/plain');
    const head = await headObject(key);

    expect(put.status).toBe(200);
    expect(head.status).toBe(200);
    expect(head.headers.get('content-length')).toBe(String(body.length));
    expect(head.headers.get('content-type')).toBe('text/plain');
  });

  it('refuses an unsigned GET of a stored object', async () => {
    const key = `test/${randomUUID()}.txt`;
    await putObject(key, Buffer.from('private'), 'text/plain');

    const response = await anonymousGet(key);

    expect(response.status).toBe(403);
  });
});
