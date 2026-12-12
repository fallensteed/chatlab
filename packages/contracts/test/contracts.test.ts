import { describe, expect, it } from 'vitest';
import type { z } from 'zod';
import * as contracts from '../src/index';
import {
  ERROR_CODES,
  appSettingsUpdateRequestSchema,
  authCallbackRequestSchema,
  authLoginRequestSchema,
  channelCreateRequestSchema,
  channelReorderRequestSchema,
  channelUpdateRequestSchema,
  errorResponseSchema,
  inviteAcceptRequestSchema,
  inviteCreateRequestSchema,
  memberBanRequestSchema,
  memberUpdateRoleRequestSchema,
  messageEditRequestSchema,
  messageSendRequestSchema,
  readStateUpdateRequestSchema,
  serverCreateRequestSchema,
  serverUpdateRequestSchema,
  uploadCreateRequestSchema,
  realtimeEventSchema,
  clientFrameSchema,
  messageViewSchema,
  serverEventSchema,
  channelMemberViewSchema,
  channelViewSchema,
  privateChannelListResponseSchema,
} from '../src/index';

const id = '0b9d1c0e-6c1f-4a53-9a55-3f1d2a4f8e10';
const id2 = '1c9d1c0e-6c1f-4a53-9a55-3f1d2a4f8e11';
const at = '2026-12-12T10:00:00.000Z';

const author = { id, displayName: 'Ada' };
const messageView = {
  id,
  channelId: id2,
  serverId: id,
  seq: 3,
  author,
  body: 'hello',
  state: 'live',
  createdAt: at,
  editedAt: null,
  attachments: [],
};
const channelView = {
  id: id2,
  name: 'general',
  topic: '',
  visibility: 'public',
  lastSeq: 0,
};
const memberView = { userId: id, displayName: 'Ada', role: 'member' };
const serverView = { id, name: 'Lab', visibility: 'public' };

type Case = [string, z.ZodType, Record<string, unknown>, string];

/** Each request schema with a minimal valid payload and one required key. */
const requestCases: Case[] = [
  ['serverCreateRequest', serverCreateRequestSchema, { name: 'Lab', visibility: 'public' }, 'name'],
  ['inviteAcceptRequest', inviteAcceptRequestSchema, { code: 'abc' }, 'code'],
  ['memberUpdateRoleRequest', memberUpdateRoleRequestSchema, { role: 'admin' }, 'role'],
  ['channelCreateRequest', channelCreateRequestSchema, { name: 'general' }, 'name'],
  ['channelReorderRequest', channelReorderRequestSchema, { channelIds: [id] }, 'channelIds'],
  ['messageSendRequest', messageSendRequestSchema, { clientKey: id, body: 'hi' }, 'clientKey'],
  ['messageEditRequest', messageEditRequestSchema, { body: 'hi' }, 'body'],
  ['readStateUpdateRequest', readStateUpdateRequestSchema, { lastReadSeq: 4 }, 'lastReadSeq'],
  [
    'uploadCreateRequest',
    uploadCreateRequestSchema,
    { filename: 'a.png', contentType: 'image/png', sizeBytes: 10 },
    'filename',
  ],
  [
    'appSettingsUpdateRequest',
    appSettingsUpdateRequestSchema,
    { serverCreation: 'everyone' },
    'serverCreation',
  ],
];

/** Requests whose keys are all optional but at least one is needed. */
const optionalOnlyCases: Array<[string, z.ZodType, Record<string, unknown>]> = [
  ['serverUpdateRequest', serverUpdateRequestSchema, { name: 'New' }],
  ['channelUpdateRequest', channelUpdateRequestSchema, { topic: 'x' }],
];

const optionalBodies: Array<[string, z.ZodType, Record<string, unknown>]> = [
  ['authLoginRequest', authLoginRequestSchema, {}],
  ['memberBanRequest', memberBanRequestSchema, {}],
  ['inviteCreateRequest', inviteCreateRequestSchema, {}],
];

describe('request schemas', () => {
  it.each(requestCases)('%s accepts a minimal valid payload', (_name, schema, valid) => {
    expect(schema.safeParse(valid).success).toBe(true);
  });

  it.each(requestCases)('%s rejects a missing required field', (_name, schema, valid, key) => {
    const rest = Object.fromEntries(Object.entries(valid).filter(([name]) => name !== key));
    expect(schema.safeParse(rest).success).toBe(false);
  });

  it.each([
    ...requestCases.map(([n, s, v]) => [n, s, v] as const),
    ...optionalOnlyCases,
    ...optionalBodies,
  ])('%s rejects unknown keys', (_name, schema, valid) => {
    expect(schema.safeParse({ ...valid, surprise: 1 }).success).toBe(false);
  });

  it.each(optionalOnlyCases)('%s needs at least one field', (_name, schema, valid) => {
    expect(schema.safeParse({}).success).toBe(false);
    expect(schema.safeParse(valid).success).toBe(true);
  });

  it.each(optionalBodies)('%s accepts an empty body', (_name, schema, valid) => {
    expect(schema.safeParse(valid).success).toBe(true);
  });
});

describe('text and size limits', () => {
  const edge: Array<[string, z.ZodType, (value: string) => unknown, number]> = [
    ['server name', serverCreateRequestSchema, (v) => ({ name: v, visibility: 'public' }), 100],
    ['channel name', channelCreateRequestSchema, (v) => ({ name: v }), 80],
    ['channel topic', channelCreateRequestSchema, (v) => ({ name: 'a', topic: v }), 250],
    ['message body', messageEditRequestSchema, (v) => ({ body: v }), 4000],
    ['ban reason', memberBanRequestSchema, (v) => ({ reason: v }), 500],
    [
      'filename',
      uploadCreateRequestSchema,
      (v) => ({ filename: v, contentType: 'text/plain', sizeBytes: 1 }),
      255,
    ],
  ];

  it.each(edge)('%s accepts the limit and rejects one past it', (_n, schema, build, limit) => {
    expect(schema.safeParse(build('a'.repeat(limit))).success).toBe(true);
    expect(schema.safeParse(build('a'.repeat(limit + 1))).success).toBe(false);
  });

  it('trims names and rejects a name empty after trimming', () => {
    expect(channelCreateRequestSchema.parse({ name: '  dev ' }).name).toBe('dev');
    expect(channelCreateRequestSchema.safeParse({ name: '   ' }).success).toBe(false);
  });

  it('defaults channel visibility to public and accepts private', () => {
    expect(channelCreateRequestSchema.parse({ name: 'a' }).visibility).toBe('public');
    expect(channelCreateRequestSchema.parse({ name: 'a', visibility: 'private' }).visibility).toBe(
      'private',
    );
    expect(channelCreateRequestSchema.safeParse({ name: 'a', visibility: 'secret' }).success).toBe(
      false,
    );
  });

  it('never accepts visibility when updating a channel', () => {
    expect(channelUpdateRequestSchema.safeParse({ visibility: 'private' }).success).toBe(false);
  });

  it('limits attachments per message to 10 and requires a body or an attachment', () => {
    const send = (extra: object) =>
      messageSendRequestSchema.safeParse({ clientKey: id, ...extra }).success;
    expect(send({ attachmentIds: Array(10).fill(id) })).toBe(true);
    expect(send({ attachmentIds: Array(11).fill(id) })).toBe(false);
    expect(send({})).toBe(false);
    expect(send({ body: '' })).toBe(false);
  });

  it('limits invite uses and lifetime', () => {
    const invite = (body: object) => inviteCreateRequestSchema.safeParse(body).success;
    expect(invite({ maxUses: null, expiresInHours: 720 })).toBe(true);
    expect(invite({ maxUses: 1000, expiresInHours: 1 })).toBe(true);
    expect(invite({ maxUses: 1001 })).toBe(false);
    expect(invite({ maxUses: 0 })).toBe(false);
    expect(invite({ expiresInHours: 721 })).toBe(false);
    expect(invite({ expiresInHours: 0 })).toBe(false);
    expect(inviteCreateRequestSchema.parse({}).expiresInHours).toBe(168);
  });

  it('limits the reorder list to 500 channel ids', () => {
    const reorder = (count: number) =>
      channelReorderRequestSchema.safeParse({ channelIds: Array(count).fill(id) }).success;
    expect(reorder(500)).toBe(true);
    expect(reorder(501)).toBe(false);
    expect(reorder(0)).toBe(false);
  });

  it('rejects an upload of zero bytes and a read state below zero', () => {
    const upload = { filename: 'a', contentType: 'text/plain', sizeBytes: 0 };
    expect(uploadCreateRequestSchema.safeParse(upload).success).toBe(false);
    expect(readStateUpdateRequestSchema.safeParse({ lastReadSeq: -1 }).success).toBe(false);
  });

  it.each([
    ['/', '/'],
    ['/s/x/c/y?a=1', '/s/x/c/y?a=1'],
    ['//evil', '/'],
    ['/\\evil', '/'],
    ['https://x', '/'],
    ['/a\r\nb', '/'],
    [`/${'a'.repeat(512)}`, '/'],
    ['', '/'],
  ])('resolves returnTo %j to %j', (input, expected) => {
    expect(authLoginRequestSchema.parse({ returnTo: input }).returnTo).toBe(expected);
  });

  it('resolves an absent returnTo to the root', () => {
    expect(authLoginRequestSchema.parse({}).returnTo).toBe('/');
  });

  it('strips unknown callback keys and accepts an error-only query', () => {
    expect(authCallbackRequestSchema.parse({ code: 'c', state: 's', session_state: 'x' })).toEqual({
      code: 'c',
      state: 's',
    });
    expect(authCallbackRequestSchema.parse({ error: 'access_denied' })).toEqual({
      error: 'access_denied',
    });
  });
});

describe('response schemas', () => {
  it('has a message view without session or secret fields', () => {
    const parsed = messageViewSchema.parse({ ...messageView, session: 'x', secret: 'y' });
    expect(Object.keys(parsed)).not.toContain('session');
    expect(Object.keys(parsed)).not.toContain('secret');
  });

  it('shows a deleted message with a null body', () => {
    expect(
      messageViewSchema.safeParse({ ...messageView, state: 'deleted', body: null }).success,
    ).toBe(true);
  });

  it('lists private channels without topic or messages', () => {
    const parsed = privateChannelListResponseSchema.parse({
      items: [{ id, name: 'x', memberCount: 2, topic: 'leak' }],
      nextCursor: null,
    });
    expect(parsed.items[0]).toEqual({ id, name: 'x', memberCount: 2 });
  });

  it('describes a channel member', () => {
    const view = { userId: id, displayName: 'Ada', addedBy: id2, addedAt: at };
    expect(channelMemberViewSchema.parse(view)).toEqual(view);
  });
});

describe('error envelope', () => {
  it.each([...ERROR_CODES])('round-trips %s', (code) => {
    const error =
      code === 'VALIDATION_FAILED'
        ? {
            code,
            message: 'bad',
            requestId: 'r1',
            details: [{ path: 'body.name', issue: 'too_long' }],
          }
        : { code, message: 'bad', requestId: 'r1' };
    expect(errorResponseSchema.parse({ error })).toEqual({ error });
  });

  it('lists every documented code', () => {
    expect(ERROR_CODES).toHaveLength(19);
  });

  it('rejects an unknown code and details on other codes', () => {
    expect(
      errorResponseSchema.safeParse({ error: { code: 'NOPE', message: 'x', requestId: 'r' } })
        .success,
    ).toBe(false);
    const withDetails = { code: 'NOT_FOUND', message: 'x', requestId: 'r', details: [] };
    expect(errorResponseSchema.safeParse({ error: withDetails }).success).toBe(false);
  });
});

const envelope = (type: string, scope: string, payload: object, extra: object = {}) => ({
  type,
  version: 1,
  id,
  at,
  scope,
  serverId: scope === 'channel' || scope === 'server' ? id : null,
  channelId: scope === 'channel' ? id2 : null,
  seq: scope === 'channel' ? 7 : null,
  payload,
  ...extra,
});

const serverScope = (type: string, payload: object, extra: object = {}) =>
  envelope(type, 'server', payload, extra);

const documentedEvents: Array<[string, unknown]> = [
  ['messageCreated', envelope('messageCreated', 'channel', { message: messageView })],
  ['messageEdited', envelope('messageEdited', 'channel', { message: messageView })],
  ['messageDeleted', envelope('messageDeleted', 'channel', { messageId: id, deletedBy: id2 })],
  ['serverUpdated', serverScope('serverUpdated', { server: serverView })],
  ['serverDeleted', serverScope('serverDeleted', { reason: 'disabled' })],
  ['channelCreated', serverScope('channelCreated', { channel: channelView }, { channelId: id2 })],
  ['channelUpdated', serverScope('channelUpdated', { channel: channelView }, { channelId: id2 })],
  ['channelOrderChanged', serverScope('channelOrderChanged', {})],
  ['channelDeleted', serverScope('channelDeleted', { channelId: id2 }, { channelId: id2 })],
  [
    'channelMemberAdded',
    serverScope('channelMemberAdded', { channel: channelView, userId: id }, { channelId: id2 }),
  ],
  [
    'channelMemberRemoved',
    serverScope('channelMemberRemoved', { channelId: id2, userId: id }, { channelId: id2 }),
  ],
  ['memberJoined', serverScope('memberJoined', { member: memberView })],
  ['memberLeft', serverScope('memberLeft', { userId: id })],
  ['memberRemoved', serverScope('memberRemoved', { userId: id })],
  ['memberBanned', serverScope('memberBanned', { userId: id })],
  ['memberRoleChanged', serverScope('memberRoleChanged', { userId: id, role: 'admin' })],
  ['sessionRevoked', envelope('sessionRevoked', 'user', { reason: 'signedOut' })],
  ['readStateUpdated', envelope('readStateUpdated', 'user', { channelId: id2, lastReadSeq: 3 })],
  ['ready', envelope('ready', 'connection', { userId: id, heartbeatSeconds: 30 })],
  ['subscribed', envelope('subscribed', 'connection', { channelId: id2, lastSeq: 9 })],
  [
    'subscribeDenied',
    envelope('subscribeDenied', 'connection', { channelId: id2, code: 'NOT_FOUND' }),
  ],
  [
    'resyncRequired',
    envelope('resyncRequired', 'connection', {
      channelId: id2,
      code: 'RESYNC_REQUIRED',
      reason: 'retention',
      lastSeq: 9,
    }),
  ],
  ['pong', envelope('pong', 'connection', { nonce: 'n' })],
  [
    'error',
    envelope('error', 'connection', { code: 'RATE_LIMITED', message: 'slow', requestId: 'r' }),
  ],
  ['typingStarted', envelope('typingStarted', 'channel', { userId: id }, { seq: null })],
];

describe('realtime events', () => {
  it.each(documentedEvents)('parses %s', (type, event) => {
    const parsed = realtimeEventSchema.parse(event);
    expect(parsed.type).toBe(type);
  });

  it('gives a channel no raw position, so gaps cannot reveal hidden private channels', () => {
    const parsed = channelViewSchema.parse({ ...channelView, position: 3 });
    expect(parsed).not.toHaveProperty('position');
  });

  it('sends a channel order change without any order in it', () => {
    const withOrder = serverScope('channelOrderChanged', { channelIds: [id2] });
    expect(realtimeEventSchema.safeParse(withOrder).success).toBe(false);
  });

  it('rejects an unknown type', () => {
    expect(realtimeEventSchema.safeParse(envelope('mystery', 'server', {})).success).toBe(false);
  });

  it('rejects a payload that does not fit its type', () => {
    expect(realtimeEventSchema.safeParse(serverScope('memberLeft', { user: id })).success).toBe(
      false,
    );
  });

  it('requires a seq on channel events and none on server events', () => {
    const withoutSeq = envelope(
      'messageDeleted',
      'channel',
      { messageId: id, deletedBy: id },
      { seq: null },
    );
    expect(realtimeEventSchema.safeParse(withoutSeq).success).toBe(false);
    const withSeq = serverScope('memberLeft', { userId: id }, { seq: 4 });
    expect(realtimeEventSchema.safeParse(withSeq).success).toBe(false);
  });

  it('exposes the server-scope union on its own', () => {
    expect(serverEventSchema.safeParse(serverScope('memberLeft', { userId: id })).success).toBe(
      true,
    );
  });
});

describe('client frames', () => {
  const frames: Array<[string, object]> = [
    ['subscribe', { type: 'subscribe', channels: [{ channelId: id, lastSeq: null }] }],
    ['unsubscribe', { type: 'unsubscribe', channelIds: [id] }],
    ['ping', { type: 'ping', nonce: 'n' }],
    ['typing', { type: 'typing', channelId: id }],
  ];

  it.each(frames)('parses %s', (type, frame) => {
    expect(clientFrameSchema.parse(frame).type).toBe(type);
  });

  it('rejects unknown keys, unknown types and oversize lists', () => {
    expect(clientFrameSchema.safeParse({ type: 'ping', nonce: 'n', extra: 1 }).success).toBe(false);
    expect(clientFrameSchema.safeParse({ type: 'nope' }).success).toBe(false);
    expect(clientFrameSchema.safeParse({ type: 'ping', nonce: 'n'.repeat(65) }).success).toBe(
      false,
    );
    const channels = Array(201).fill({ channelId: id, lastSeq: 0 });
    expect(clientFrameSchema.safeParse({ type: 'subscribe', channels }).success).toBe(false);
    expect(
      clientFrameSchema.safeParse({ type: 'unsubscribe', channelIds: Array(201).fill(id) }).success,
    ).toBe(false);
  });
});

describe('exports', () => {
  it('keeps the original exports', () => {
    expect(contracts.idSchema).toBeDefined();
    expect(contracts.pageRequestSchema).toBeDefined();
    expect(contracts.healthResponseSchema).toBeDefined();
  });
});
