import { eq } from 'drizzle-orm';
import { MemoryObjectStore } from '../../../src/modules/files/adapters/memory-object-store';
import { upload } from '../../../src/modules/files';
import type { Database } from '../../../src/db/client';
import { messagingWorld, type MessagingWorld } from '../../support/messaging-world';

const ELEVEN = 11;
export const PNG = { filename: 'cat.png', contentType: 'image/png', sizeBytes: ELEVEN };
export const idOf = (body: Record<string, unknown> | null): string => String(body?.['id']);

export interface FilesFixture {
  world: MessagingWorld;
  store: MemoryObjectStore;
  /** ada owns a server with a public "lobby" and a private "vault"; bob joined the server only. */
  ada: string;
  bob: string;
  lobby: string;
  vault: string;
  serverId: string;
}

/** Builds the app with the files routes over an in-memory object store. */
export async function filesFixture(
  database: { db: Database; adminUrl: string },
  store: MemoryObjectStore = new MemoryObjectStore(),
): Promise<FilesFixture> {
  const world = await messagingWorld(database, undefined, undefined, undefined, store);
  const ada = await world.signIn('ada');
  const bob = await world.signIn('bob');
  const server = await world.call(ada, 'POST', '/api/servers', {
    name: 'Lab',
    visibility: 'public',
  });
  const serverId = idOf(server.body);
  await world.call(bob, 'POST', `/api/servers/${serverId}/join`);
  const url = `/api/servers/${serverId}/channels`;
  const lobby = idOf((await world.call(ada, 'POST', url, { name: 'lobby' })).body);
  const vault = idOf(
    (await world.call(ada, 'POST', url, { name: 'vault', visibility: 'private' })).body,
  );
  return { world, store, ada, bob, lobby, vault, serverId };
}

/** Creates an upload through the route and puts the declared bytes into the store. */
export async function createAndPut(fixture: FilesFixture, token: string, channelId: string) {
  const created = await fixture.world.call(
    token,
    'POST',
    `/api/channels/${channelId}/uploads`,
    PNG,
  );
  const body = created.body as {
    uploadId: string;
    putUrl: string;
    putHeaders: Record<string, string>;
  };
  fixture.store.upload(body.putUrl, body.putHeaders, Buffer.alloc(PNG.sizeBytes));
  return body.uploadId;
}

/** Stands in for message.send (P5-C6): marks an upload attached to a real message. */
export async function attach(database: { db: Database }, uploadId: string, messageId: string) {
  await database.db
    .update(upload)
    .set({ state: 'attached', messageId })
    .where(eq(upload.id, uploadId));
}
