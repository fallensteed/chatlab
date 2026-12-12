import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { upload } from '../../../src/modules/files';
import { closeTestApps } from '../../support/app';
import { useTestDatabase } from '../../support/db';
import { createAndPut, filesFixture, idOf, PNG, type FilesFixture } from '../files/files-fixture';

const keyOf = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

describe('messages with attachments', () => {
  const database = useTestDatabase();
  let fixture: FilesFixture;

  beforeEach(async () => {
    fixture = await filesFixture(database);
  });
  afterEach(async () => {
    await fixture.world.stop();
    await closeTestApps();
  });

  const send = (token: string, channelId: string, payload: object) =>
    fixture.world.call(token, 'POST', `/api/channels/${channelId}/messages`, payload);

  /** An upload of `token` in `channelId` that went through upload.complete. */
  async function uploaded(token: string, channelId: string): Promise<string> {
    const uploadId = await createAndPut(fixture, token, channelId);
    await fixture.world.call(token, 'POST', `/api/uploads/${uploadId}/complete`);
    return uploadId;
  }
  const stateOf = async (uploadId: string) =>
    (await database.db.select().from(upload).where(eq(upload.id, uploadId)))[0];

  it('attaches two uploaded files and lists them in upload order', async () => {
    const first = await uploaded(fixture.ada, fixture.lobby);
    const second = await uploaded(fixture.ada, fixture.lobby);

    const sent = await send(fixture.ada, fixture.lobby, {
      clientKey: keyOf(1),
      body: 'two files',
      attachmentIds: [second, first],
    });

    expect(sent.status).toBe(201);
    const attachments = (sent.body as { attachments: { id: string }[] }).attachments;
    expect(attachments.map((attachment) => attachment.id)).toEqual([first, second]);
    expect(attachments[0]).toEqual({ id: first, ...PNG });
    expect(await stateOf(first)).toMatchObject({ state: 'attached', messageId: idOf(sent.body) });
  });

  it('accepts a message with attachments and no body, and history shows both', async () => {
    const uploadId = await uploaded(fixture.ada, fixture.lobby);

    const sent = await send(fixture.ada, fixture.lobby, {
      clientKey: keyOf(1),
      attachmentIds: [uploadId],
    });
    const history = await fixture.world.call(
      fixture.bob,
      'GET',
      `/api/channels/${fixture.lobby}/messages`,
    );

    expect(sent).toMatchObject({ status: 201, body: { body: null, state: 'live' } });
    const [item] = (history.body as { items: { attachments: { id: string }[] }[] }).items;
    expect(item?.attachments.map((attachment) => attachment.id)).toEqual([uploadId]);
  });

  it('carries the attachments in timeline replay', async () => {
    const uploadId = await uploaded(fixture.ada, fixture.lobby);
    await send(fixture.ada, fixture.lobby, { clientKey: keyOf(1), attachmentIds: [uploadId] });

    const events = await fixture.world.messaging.timeline.eventsAfter(fixture.lobby, 0, 10);

    expect(events.map((event) => event.message.attachments.map(({ id }) => id))).toEqual([
      [uploadId],
    ]);
  });

  describe('refuses with UPLOAD_NOT_READY and changes nothing', () => {
    it.each([
      ['an unknown id', () => Promise.resolve(keyOf(9))],
      ['an upload of another channel', async () => uploaded(fixture.ada, fixture.vault)],
      ['an upload of another uploader', async () => uploaded(fixture.bob, fixture.lobby)],
      ['an upload still requested', async () => createAndPut(fixture, fixture.ada, fixture.lobby)],
    ])('for %s', async (_label, makeId) => {
      const mine = await uploaded(fixture.ada, fixture.lobby);
      const foreign = await makeId();

      const reply = await send(fixture.ada, fixture.lobby, {
        clientKey: keyOf(1),
        body: 'x',
        attachmentIds: [mine, foreign],
      });

      expect(reply).toMatchObject({ status: 409, body: { error: { code: 'UPLOAD_NOT_READY' } } });
      expect(await stateOf(mine)).toMatchObject({ state: 'uploaded', messageId: null });
      const history = await fixture.world.call(
        fixture.ada,
        'GET',
        `/api/channels/${fixture.lobby}/messages`,
      );
      expect((history.body as { items: unknown[] }).items).toEqual([]);
    });

    it('for an upload already attached to another message', async () => {
      const uploadId = await uploaded(fixture.ada, fixture.lobby);
      await send(fixture.ada, fixture.lobby, { clientKey: keyOf(1), attachmentIds: [uploadId] });

      const reply = await send(fixture.ada, fixture.lobby, {
        clientKey: keyOf(2),
        attachmentIds: [uploadId],
      });

      expect(reply).toMatchObject({ status: 409, body: { error: { code: 'UPLOAD_NOT_READY' } } });
    });

    it('for the same id named twice', async () => {
      const uploadId = await uploaded(fixture.ada, fixture.lobby);

      const reply = await send(fixture.ada, fixture.lobby, {
        clientKey: keyOf(1),
        attachmentIds: [uploadId, uploadId],
      });

      expect(reply).toMatchObject({ status: 409, body: { error: { code: 'UPLOAD_NOT_READY' } } });
    });
  });

  it('lets exactly one of two concurrent sends have the same upload', async () => {
    const uploadId = await uploaded(fixture.ada, fixture.lobby);

    const replies = await Promise.all([
      send(fixture.ada, fixture.lobby, { clientKey: keyOf(1), attachmentIds: [uploadId] }),
      send(fixture.ada, fixture.lobby, { clientKey: keyOf(2), attachmentIds: [uploadId] }),
    ]);

    expect(replies.map((reply) => reply.status).sort((a, b) => a - b)).toEqual([201, 409]);
  });

  describe('a repeated clientKey', () => {
    it('returns the stored message with its attachments, even though they are attached now', async () => {
      const uploadId = await uploaded(fixture.ada, fixture.lobby);
      const payload = { clientKey: keyOf(1), body: 'again', attachmentIds: [uploadId] };
      const first = await send(fixture.ada, fixture.lobby, payload);

      const repeat = await send(fixture.ada, fixture.lobby, payload);

      expect(repeat.status).toBe(200);
      expect(repeat.body).toEqual(first.body);
    });

    it('with another attachment set is IDEMPOTENCY_CONFLICT', async () => {
      const first = await uploaded(fixture.ada, fixture.lobby);
      const second = await uploaded(fixture.ada, fixture.lobby);
      await send(fixture.ada, fixture.lobby, { clientKey: keyOf(1), attachmentIds: [first] });

      const repeat = await send(fixture.ada, fixture.lobby, {
        clientKey: keyOf(1),
        attachmentIds: [second],
      });

      expect(repeat).toMatchObject({
        status: 409,
        body: { error: { code: 'IDEMPOTENCY_CONFLICT' } },
      });
      expect(await stateOf(second)).toMatchObject({ state: 'uploaded' });
    });
  });

  it('expires the uploads of a deleted message and shows the tombstone without attachments', async () => {
    const uploadId = await uploaded(fixture.ada, fixture.lobby);
    const sent = await send(fixture.ada, fixture.lobby, {
      clientKey: keyOf(1),
      body: 'oops',
      attachmentIds: [uploadId],
    });

    await fixture.world.call(fixture.ada, 'DELETE', `/api/messages/${idOf(sent.body)}`);

    expect(await stateOf(uploadId)).toMatchObject({ state: 'expired', messageId: null });
    const history = await fixture.world.call(
      fixture.ada,
      'GET',
      `/api/channels/${fixture.lobby}/messages`,
    );
    expect((history.body as { items: unknown[] }).items).toMatchObject([
      { state: 'deleted', attachments: [] },
    ]);
  });

  it('keeps the attachments when the body is edited', async () => {
    const uploadId = await uploaded(fixture.ada, fixture.lobby);
    const sent = await send(fixture.ada, fixture.lobby, {
      clientKey: keyOf(1),
      body: 'before',
      attachmentIds: [uploadId],
    });

    const edited = await fixture.world.call(
      fixture.ada,
      'PATCH',
      `/api/messages/${idOf(sent.body)}`,
      {
        body: 'after',
      },
    );

    expect(edited).toMatchObject({
      status: 200,
      body: { body: 'after', attachments: [{ id: uploadId }] },
    });
  });
});
