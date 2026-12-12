import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { asc, eq } from 'drizzle-orm';
import { auditEntry } from '../../../src/modules/audit/adapters/schema';
import { channel } from '../../../src/modules/channels';
import { channelEvent, message } from '../../../src/modules/messaging';
import { closeTestApps } from '../../support/app';
import { useTestDatabase } from '../../support/db';
import {
  failingAfterPublish,
  messagingWorld,
  type MessagingWorld,
} from '../../support/messaging-world';

const keyOf = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const idOf = (body: Record<string, unknown> | null): string => String(body?.['id']);
const TOO_LONG = 4001;

describe('message routes', () => {
  const database = useTestDatabase();
  let world: MessagingWorld;

  beforeEach(async () => {
    world = await messagingWorld(database);
  });
  afterEach(async () => {
    await world.stop();
    await closeTestApps();
  });

  /** A public server owned by ada with a public "lobby" and a private "vault" ada is in. */
  async function setup(...members: string[]) {
    const ada = await world.signIn('ada');
    const created = await world.call(ada, 'POST', '/api/servers', {
      name: 'Lab',
      visibility: 'public',
    });
    const serverId = idOf(created.body);
    const tokens: Record<string, string> = { ada };
    for (const name of members) {
      tokens[name] = await world.signIn(name);
      await world.call(tokens[name], 'POST', `/api/servers/${serverId}/join`);
    }
    const url = `/api/servers/${serverId}/channels`;
    const lobby = idOf((await world.call(ada, 'POST', url, { name: 'lobby' })).body);
    const vault = idOf(
      (await world.call(ada, 'POST', url, { name: 'vault', visibility: 'private' })).body,
    );
    return { ada, serverId, lobby, vault, tokens, messages: `/api/channels/${lobby}/messages` };
  }

  const lastSeq = async (channelId: string): Promise<number> => {
    const [row] = await database.db.select().from(channel).where(eq(channel.id, channelId));
    return row?.lastSeq ?? -1;
  };

  it('sends with seq last_seq+1, one channel_event and one channel notification', async () => {
    const { ada, lobby, messages } = await setup();
    const before = world.heard.length;

    const sent = await world.call(ada, 'POST', messages, { clientKey: keyOf(1), body: 'hello' });

    expect(sent.status).toBe(201);
    expect(sent.body).toMatchObject({
      channelId: lobby,
      seq: 1,
      body: 'hello',
      state: 'live',
      clientKey: keyOf(1),
      author: { displayName: 'ada' },
      attachments: [],
    });
    const events = await database.db.select().from(channelEvent);
    expect(events).toMatchObject([{ seq: 1, type: 'messageCreated', messageId: idOf(sent.body) }]);
    expect(await lastSeq(lobby)).toBe(1);
    await expect
      .poll(() => world.heard.slice(before).filter((heard) => heard.scope === 'channel'))
      .toMatchObject([{ scope: 'channel', type: 'messageCreated', channelId: lobby, seq: 1 }]);
  });

  it('gives 20 concurrent sends the seqs 1 to 20 with no gap', async () => {
    const { ada, lobby, messages } = await setup();

    const replies = await Promise.all(
      Array.from({ length: 20 }, (_, index) =>
        world.call(ada, 'POST', messages, {
          clientKey: keyOf(index + 1),
          body: `m${String(index)}`,
        }),
      ),
    );

    expect(replies.every((reply) => reply.status === 201)).toBe(true);
    const events = await database.db
      .select()
      .from(channelEvent)
      .where(eq(channelEvent.channelId, lobby))
      .orderBy(asc(channelEvent.seq));
    expect(events.map((event) => event.seq)).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
    expect(await lastSeq(lobby)).toBe(20);
  });

  it('answers a repeated clientKey with 200 and the stored message, and no new seq', async () => {
    const { ada, lobby, messages } = await setup();
    const first = await world.call(ada, 'POST', messages, { clientKey: keyOf(1), body: 'once' });

    const again = await world.call(ada, 'POST', messages, { clientKey: keyOf(1), body: 'once' });

    expect(again.status).toBe(200);
    expect(again.body).toEqual(first.body);
    expect(await lastSeq(lobby)).toBe(1);
  });

  it('refuses the same clientKey with a different body as IDEMPOTENCY_CONFLICT', async () => {
    const { ada, messages } = await setup();
    await world.call(ada, 'POST', messages, { clientKey: keyOf(1), body: 'once' });

    const other = await world.call(ada, 'POST', messages, { clientKey: keyOf(1), body: 'twice' });

    expect(other.status).toBe(409);
    expect(other.body).toMatchObject({ error: { code: 'IDEMPOTENCY_CONFLICT' } });
  });

  it('answers UPLOAD_NOT_READY for an unknown attachment id, with or without a body', async () => {
    const { ada, lobby, messages } = await setup();
    const attachmentIds = [keyOf(9)];

    const withBody = await world.call(ada, 'POST', messages, {
      clientKey: keyOf(1),
      body: 'see',
      attachmentIds,
    });
    const alone = await world.call(ada, 'POST', messages, { clientKey: keyOf(2), attachmentIds });

    expect([withBody.status, alone.status]).toEqual([409, 409]);
    expect(withBody.body).toMatchObject({ error: { code: 'UPLOAD_NOT_READY' } });
    expect(await lastSeq(lobby)).toBe(0);
  });

  it('refuses a body over 4000 characters and an empty message as VALIDATION_FAILED', async () => {
    const { ada, messages } = await setup();

    const long = await world.call(ada, 'POST', messages, {
      clientKey: keyOf(1),
      body: 'x'.repeat(TOO_LONG),
    });
    const empty = await world.call(ada, 'POST', messages, { clientKey: keyOf(2) });

    expect(long.body).toMatchObject({ error: { code: 'VALIDATION_FAILED' } });
    expect(empty.status).toBe(400);
  });

  it('lets the author edit and takes a seq, even for the same body', async () => {
    const { ada, lobby, messages } = await setup();
    const sent = await world.call(ada, 'POST', messages, { clientKey: keyOf(1), body: 'first' });
    const url = `/api/messages/${idOf(sent.body)}`;

    const edited = await world.call(ada, 'PATCH', url, { body: 'second' });
    const same = await world.call(ada, 'PATCH', url, { body: 'second' });

    expect(edited.status).toBe(200);
    expect(edited.body).toMatchObject({ body: 'second', seq: 1 });
    expect(edited.body?.['editedAt']).not.toBeNull();
    expect(same.status).toBe(200);
    expect(await lastSeq(lobby)).toBe(3);
    const types = (
      await database.db.select().from(channelEvent).orderBy(asc(channelEvent.seq))
    ).map((event) => event.type);
    expect(types).toEqual(['messageCreated', 'messageEdited', 'messageEdited']);
  });

  it('refuses an edit by another user as FORBIDDEN and an edit of a deleted message as CONFLICT', async () => {
    const { ada, tokens, messages } = await setup('bo');
    const sent = await world.call(ada, 'POST', messages, { clientKey: keyOf(1), body: 'mine' });
    const url = `/api/messages/${idOf(sent.body)}`;

    const foreign = await world.call(tokens['bo'] ?? '', 'PATCH', url, { body: 'hijack' });
    await world.call(ada, 'DELETE', url);
    const late = await world.call(ada, 'PATCH', url, { body: 'late' });

    expect(foreign.status).toBe(403);
    expect(late.body).toMatchObject({ error: { code: 'CONFLICT' } });
  });

  it('lets a moderator delete: tombstone, audit by ids only, and a repeat is 204 without a seq', async () => {
    const { ada, serverId, lobby, tokens, messages } = await setup('bo', 'mo');
    await world.setRole(serverId, 'mo', 'moderator');
    const sent = await world.call(tokens['bo'] ?? '', 'POST', messages, {
      clientKey: keyOf(1),
      body: 'secret text',
    });
    const url = `/api/messages/${idOf(sent.body)}`;

    const deleted = await world.call(tokens['mo'] ?? '', 'DELETE', url);
    const seqAfterDelete = await lastSeq(lobby);
    const repeat = await world.call(tokens['mo'] ?? '', 'DELETE', url);

    expect([deleted.status, repeat.status]).toEqual([204, 204]);
    expect(await lastSeq(lobby)).toBe(seqAfterDelete);
    const [row] = await database.db.select().from(message);
    expect(row).toMatchObject({
      body: null,
      state: 'deleted',
      deletedBy: await world.userId('mo'),
    });
    const audits = await database.db
      .select()
      .from(auditEntry)
      .where(eq(auditEntry.action, 'message.delete'));
    expect(audits).toHaveLength(1);
    expect(JSON.stringify(audits[0])).toContain(await world.userId('bo'));
    expect(JSON.stringify(audits[0])).not.toContain('secret text');
    expect(ada).not.toBe('');
  });

  it('lets an author delete without an audit entry, and refuses a member deleting another', async () => {
    const { ada, tokens, messages } = await setup('bo');
    const own = await world.call(tokens['bo'] ?? '', 'POST', messages, {
      clientKey: keyOf(1),
      body: 'mine',
    });
    const foreign = await world.call(ada, 'POST', messages, { clientKey: keyOf(2), body: 'ada' });

    const refused = await world.call(
      tokens['bo'] ?? '',
      'DELETE',
      `/api/messages/${idOf(foreign.body)}`,
    );
    const removed = await world.call(
      tokens['bo'] ?? '',
      'DELETE',
      `/api/messages/${idOf(own.body)}`,
    );

    expect([refused.status, removed.status]).toEqual([403, 204]);
    expect(
      await database.db.select().from(auditEntry).where(eq(auditEntry.action, 'message.delete')),
    ).toEqual([]);
  });

  it('pages history newest first with stable cursors and shows tombstones', async () => {
    const { ada, messages } = await setup();
    const ids: string[] = [];
    for (let n = 1; n <= 5; n += 1) {
      const sent = await world.call(ada, 'POST', messages, {
        clientKey: keyOf(n),
        body: `m${String(n)}`,
      });
      ids.push(idOf(sent.body));
    }
    await world.call(ada, 'DELETE', `/api/messages/${ids[3] ?? ''}`);

    const first = await world.call(ada, 'GET', `${messages}?limit=2`);
    const cursor = String(first.body?.['nextCursor']);
    const second = await world.call(ada, 'GET', `${messages}?limit=2&cursor=${cursor}`);
    const third = await world.call(
      ada,
      'GET',
      `${messages}?limit=2&cursor=${String(second.body?.['nextCursor'])}`,
    );
    const again = await world.call(ada, 'GET', `${messages}?limit=2&cursor=${cursor}`);

    const seqs = (reply: { body: Record<string, unknown> | null }) =>
      (reply.body?.['items'] as { seq: number }[]).map((item) => item.seq);
    expect([seqs(first), seqs(second), seqs(third)]).toEqual([[5, 4], [3, 2], [1]]);
    expect(third.body?.['nextCursor']).toBeNull();
    expect(again.body).toEqual(second.body);
    expect((first.body?.['items'] as unknown[])[1]).toMatchObject({ state: 'deleted', body: null });
  });

  it('refuses a cursor that is not a seq as VALIDATION_FAILED', async () => {
    const { ada, messages } = await setup();
    const cursor = Buffer.from(JSON.stringify(['abc'])).toString('base64url');

    const reply = await world.call(ada, 'GET', `${messages}?cursor=${cursor}`);

    expect(reply.body).toMatchObject({ error: { code: 'VALIDATION_FAILED' } });
  });

  it('answers a hidden private channel and its messages exactly like a random id', async () => {
    const { ada, vault, tokens } = await setup('bo');
    const sent = await world.call(ada, 'POST', `/api/channels/${vault}/messages`, {
      clientKey: keyOf(1),
      body: 'hidden',
    });
    const bo = tokens['bo'] ?? '';
    const random = keyOf(77);
    const strip = (reply: { status: number; body: Record<string, unknown> | null }) => {
      const error = (reply.body?.['error'] ?? {}) as Record<string, unknown>;
      return { status: reply.status, code: error['code'], message: error['message'] };
    };

    const requests: [string, string, object | undefined][] = [
      ['GET', `/api/channels/${vault}/messages`, undefined],
      ['POST', `/api/channels/${vault}/messages`, { clientKey: keyOf(2), body: 'x' }],
      ['PATCH', `/api/messages/${idOf(sent.body)}`, { body: 'x' }],
      ['DELETE', `/api/messages/${idOf(sent.body)}`, undefined],
    ];
    const randoms: [string, string, object | undefined][] = [
      ['GET', `/api/channels/${random}/messages`, undefined],
      ['POST', `/api/channels/${random}/messages`, { clientKey: keyOf(2), body: 'x' }],
      ['PATCH', `/api/messages/${random}`, { body: 'x' }],
      ['DELETE', `/api/messages/${random}`, undefined],
    ];
    const hidden = await Promise.all(requests.map(([m, u, p]) => world.call(bo, m, u, p)));
    const unknown = await Promise.all(randoms.map(([m, u, p]) => world.call(bo, m, u, p)));

    expect(hidden.map(strip)).toEqual(unknown.map(strip));
    expect(hidden[0]?.status).toBe(404);
  });

  it('leaves no message, event, seq change, audit or notification when the send rolls back', async () => {
    const failing = await messagingWorld(database, failingAfterPublish);
    await world.stop();
    world = failing;
    const { ada, lobby, messages } = await setup();
    const channelHeard = () => failing.heard.filter((heard) => heard.scope === 'channel');
    const before = channelHeard().length;

    const reply = await failing.call(ada, 'POST', messages, { clientKey: keyOf(1), body: 'lost' });

    expect(reply.status).toBe(500);
    expect(await database.db.select().from(message)).toEqual([]);
    expect(await database.db.select().from(channelEvent)).toEqual([]);
    expect(await lastSeq(lobby)).toBe(0);
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(channelHeard()).toHaveLength(before);
  });

  it('shows clientKey only to the author', async () => {
    const { ada, tokens, messages } = await setup('bo');
    await world.call(ada, 'POST', messages, { clientKey: keyOf(1), body: 'hi' });

    const asAuthor = await world.call(ada, 'GET', messages);
    const asOther = await world.call(tokens['bo'] ?? '', 'GET', messages);

    expect((asAuthor.body?.['items'] as Record<string, unknown>[])[0]).toHaveProperty('clientKey');
    expect((asOther.body?.['items'] as Record<string, unknown>[])[0]).not.toHaveProperty(
      'clientKey',
    );
  });
});
