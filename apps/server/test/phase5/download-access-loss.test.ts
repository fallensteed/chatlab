import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Queryable } from '../../src/db/client';
import { createChannelRepo } from '../../src/modules/channels/adapters/channel-repo';
import { createTransactionRunner } from '../../src/modules/servers/adapters/transaction';
import type { Caller, ServersDependencies } from '../../src/modules/servers/domain/ports';
import { banMember } from '../../src/modules/servers/domain/use-cases/ban';
import { removeMember } from '../../src/modules/servers/domain/use-cases/remove';
import { closeTestApps } from '../support/app';
import { useTestDatabase } from '../support/db';
import { silentBus } from '../support/silent-bus';
import {
  createAndPut,
  filesFixture,
  idOf,
  type FilesFixture,
} from '../modules/files/files-fixture';

const keyOf = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

describe('a download link after losing access', () => {
  const database = useTestDatabase();
  let fixture: FilesFixture;
  let serverId: string;
  let bobId: string;

  beforeEach(async () => {
    fixture = await filesFixture(database);
    serverId = fixture.serverId;
    bobId = await fixture.world.userId('bob');
    await fixture.world.call(fixture.ada, 'PUT', `/api/channels/${fixture.vault}/members/${bobId}`);
  });
  afterEach(async () => {
    await fixture.world.stop();
    await closeTestApps();
  });

  async function adaCaller(): Promise<Caller> {
    return {
      userId: await fixture.world.userId('ada'),
      displayName: 'ada',
      userStatus: 'active',
      isAppAdmin: false,
      requestId: 'test',
    };
  }
  const serversDeps = (): ServersDependencies => ({
    inTransaction: createTransactionRunner(database.db, silentBus),
    creationPolicy: { current: () => Promise.resolve('everyone') },
    membershipEndedHook: {
      membershipEnded: (tx: Queryable, ended, userId) =>
        createChannelRepo(tx).deleteMemberships(ended, userId),
    },
    randomBytes: (size) => Buffer.alloc(size, 1),
    now: () => new Date(),
  });

  /** bob uploads a file to the channel and attaches it to his own message. */
  async function bobsAttachment(channelId: string): Promise<string> {
    const uploadId = await createAndPut(fixture, fixture.bob, channelId);
    await fixture.world.call(fixture.bob, 'POST', `/api/uploads/${uploadId}/complete`);
    const sent = await fixture.world.call(
      fixture.bob,
      'POST',
      `/api/channels/${channelId}/messages`,
      {
        clientKey: keyOf(1),
        attachmentIds: [uploadId],
      },
    );
    expect(idOf(sent.body)).not.toBe('undefined');
    return uploadId;
  }

  const download = (uploadId: string) =>
    fixture.world.call(fixture.bob, 'GET', `/api/uploads/${uploadId}/download`);

  it.each([
    [
      'removed from the server',
      'lobby',
      () => adaCaller().then((ada) => removeMember(serversDeps(), ada, serverId, bobId)),
    ],
    [
      'banned from the server',
      'lobby',
      () => adaCaller().then((ada) => banMember(serversDeps(), ada, serverId, bobId)),
    ],
    [
      'left the server',
      'lobby',
      () => fixture.world.call(fixture.bob, 'DELETE', `/api/servers/${serverId}/members/me`),
    ],
    [
      'removed from the private channel',
      'vault',
      () =>
        fixture.world.call(
          fixture.ada,
          'DELETE',
          `/api/channels/${fixture.vault}/members/${bobId}`,
        ),
    ],
  ] as const)('answers NOT_FOUND to the uploader who was %s', async (_label, where, lose) => {
    const uploadId = await bobsAttachment(where === 'lobby' ? fixture.lobby : fixture.vault);
    expect((await download(uploadId)).status).toBe(200);

    await lose();

    expect(await download(uploadId)).toMatchObject({
      status: 404,
      body: { error: { code: 'NOT_FOUND' } },
    });
  });
});
