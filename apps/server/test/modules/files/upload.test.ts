import { describe, expect, it } from 'vitest';
import {
  checkUploadRequest,
  expiryActions,
  objectKeyFor,
  verifyStoredObject,
  type UploadLimits,
  type UploadRow,
} from '../../../src/modules/files/domain/upload';

const limits: UploadLimits = {
  maxBytes: 1000,
  allowedTypes: ['image/png', 'application/pdf'],
  maxPending: 20,
};

describe('checkUploadRequest', () => {
  const request = { filename: 'a.png', contentType: 'image/png', sizeBytes: 1000 };

  it.each([
    ['accepts a size at the maximum', request, 0, { ok: true }],
    [
      'refuses one byte over the maximum',
      { ...request, sizeBytes: 1001 },
      0,
      { ok: false, code: 'PAYLOAD_TOO_LARGE' },
    ],
    [
      'refuses a type outside the allow list',
      { ...request, contentType: 'text/html' },
      0,
      { ok: false, code: 'UNSUPPORTED_MEDIA_TYPE' },
    ],
    [
      'refuses a type with parameters',
      { ...request, contentType: 'image/png; charset=utf-8' },
      0,
      { ok: false, code: 'UNSUPPORTED_MEDIA_TYPE' },
    ],
    ['compares types in lower case', { ...request, contentType: 'IMAGE/PNG' }, 0, { ok: true }],
    ['refuses at 20 pending uploads', request, 20, { ok: false, code: 'RATE_LIMITED' }],
    ['accepts 19 pending uploads', request, 19, { ok: true }],
  ])('%s', (_name, input, pending, expected) => {
    expect(checkUploadRequest(input, limits, pending)).toEqual(expected);
  });
});

describe('objectKeyFor', () => {
  it('builds the key from ids only', () => {
    expect(objectKeyFor('s1', 'c1', 'u1')).toBe('servers/s1/channels/c1/u1');
  });
});

describe('verifyStoredObject', () => {
  const upload = { contentType: 'image/png', sizeBytes: 10 };

  it.each([
    ['missing object', null, 'rejected'],
    ['size off by one', { sizeBytes: 11, contentType: 'image/png' }, 'rejected'],
    ['other type', { sizeBytes: 10, contentType: 'image/gif' }, 'rejected'],
    ['exact match', { sizeBytes: 10, contentType: 'image/png' }, 'uploaded'],
  ])('%s', (_name, head, expected) => {
    expect(verifyStoredObject(upload, head)).toBe(expected);
  });
});

describe('expiryActions', () => {
  const now = new Date('2026-01-10T12:00:00Z');
  const ago = (ms: number): Date => new Date(now.getTime() - ms);
  const HOUR = 3_600_000;
  const DAY = 24 * HOUR;
  const row = (overrides: Partial<UploadRow>): UploadRow => ({
    id: 'u',
    state: 'requested',
    updatedAt: now,
    objectDeletedAt: null,
    ...overrides,
  });

  it.each([
    ['requested at 1 h', row({ state: 'requested', updatedAt: ago(HOUR) }), 'expire'],
    ['requested just under 1 h', row({ state: 'requested', updatedAt: ago(HOUR - 1) }), undefined],
    ['uploaded at 24 h', row({ state: 'uploaded', updatedAt: ago(DAY) }), 'expire'],
    ['uploaded just under 24 h', row({ state: 'uploaded', updatedAt: ago(DAY - 1) }), undefined],
    ['expired with object kept', row({ state: 'expired', objectDeletedAt: null }), 'deleteObject'],
    [
      'expired object deleted at 7 days',
      row({ state: 'expired', objectDeletedAt: ago(7 * DAY) }),
      'deleteRow',
    ],
    [
      'expired object deleted under 7 days',
      row({ state: 'expired', objectDeletedAt: ago(7 * DAY - 1) }),
      undefined,
    ],
    ['attached is never touched', row({ state: 'attached', updatedAt: ago(30 * DAY) }), undefined],
  ])('%s', (_name, input, action) => {
    const result = expiryActions(now, [input]);
    const found = (Object.keys(result) as (keyof typeof result)[]).filter((key) =>
      result[key].includes('u'),
    );
    expect(found).toEqual(action === undefined ? [] : [action]);
  });
});
