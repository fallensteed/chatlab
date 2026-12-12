import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { upload } from '../../../src/modules/files';
import { MemoryObjectStore } from '../../../src/modules/files/adapters/memory-object-store';
import { closeTestApps } from '../../support/app';
import { useTestDatabase } from '../../support/db';
import { createAndPut, filesFixture, type FilesFixture } from './files-fixture';

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

/** A store whose deletes fail until `isBroken` is cleared. */
class FlakyObjectStore extends MemoryObjectStore {
  isBroken = false;
  override delete(key: string): Promise<void> {
    return this.isBroken ? Promise.reject(new Error('store unavailable')) : super.delete(key);
  }
}

describe('upload expiry job', () => {
  const database = useTestDatabase();
  let fixture: FilesFixture;
  let store: FlakyObjectStore;

  beforeEach(async () => {
    store = new FlakyObjectStore();
    fixture = await filesFixture(database, store);
  });
  afterEach(async () => {
    await fixture.world.stop();
    await closeTestApps();
  });

  const expire = async () => {
    await fixture.world.files?.expireUploads();
  };
  const rowOf = async (uploadId: string) =>
    (await database.db.select().from(upload).where(eq(upload.id, uploadId)))[0];
  const keyOf = async (uploadId: string) => String((await rowOf(uploadId))?.objectKey);
  async function aged(uploadId: string, ageMs: number) {
    const at = new Date(Date.now() - ageMs);
    await database.db.update(upload).set({ updatedAt: at }).where(eq(upload.id, uploadId));
  }
  async function requested(ageMs: number) {
    const id = await createAndPut(fixture, fixture.ada, fixture.lobby);
    await aged(id, ageMs);
    return id;
  }
  async function uploaded(ageMs: number) {
    const id = await createAndPut(fixture, fixture.ada, fixture.lobby);
    await fixture.world.call(fixture.ada, 'POST', `/api/uploads/${id}/complete`);
    await aged(id, ageMs);
    return id;
  }

  it('expires a requested upload after 61 minutes and an uploaded one after 25 hours, deleting their objects', async () => {
    const stale = await requested(61 * MINUTE_MS);
    const staleUploaded = await uploaded(25 * HOUR_MS);
    const staleKeys = [await keyOf(stale), await keyOf(staleUploaded)];

    await expire();

    expect(await rowOf(stale)).toMatchObject({ state: 'expired' });
    expect((await rowOf(stale))?.objectDeletedAt).toBeInstanceOf(Date);
    expect(await rowOf(staleUploaded)).toMatchObject({ state: 'expired' });
    expect(store.keys()).not.toEqual(expect.arrayContaining(staleKeys));
  });

  it('leaves younger uploads alone', async () => {
    const young = await requested(59 * MINUTE_MS);
    const youngUploaded = await uploaded(23 * HOUR_MS);

    await expire();

    expect(await rowOf(young)).toMatchObject({ state: 'requested', objectDeletedAt: null });
    expect(await rowOf(youngUploaded)).toMatchObject({ state: 'uploaded', objectDeletedAt: null });
    expect(store.keys()).toHaveLength(2);
  });

  it('retries a failed object delete on the next run', async () => {
    const stale = await uploaded(25 * HOUR_MS);
    store.isBroken = true;

    await expect(expire()).rejects.toThrow('could not be deleted');
    expect(await rowOf(stale)).toMatchObject({ state: 'expired', objectDeletedAt: null });
    expect(store.keys()).toHaveLength(1);

    store.isBroken = false;
    await expire();

    expect((await rowOf(stale))?.objectDeletedAt).toBeInstanceOf(Date);
    expect(store.keys()).toHaveLength(0);
  });

  it('drops a row 8 days after its object was deleted and keeps it at 6 days', async () => {
    const old = await uploaded(25 * HOUR_MS);
    const recent = await uploaded(25 * HOUR_MS);
    await expire();
    const deletedAt = (days: number) => ({ objectDeletedAt: new Date(Date.now() - days * DAY_MS) });
    await database.db.update(upload).set(deletedAt(8)).where(eq(upload.id, old));
    await database.db.update(upload).set(deletedAt(6)).where(eq(upload.id, recent));

    await expire();

    expect(await rowOf(old)).toBeUndefined();
    expect(await rowOf(recent)).toMatchObject({ state: 'expired' });
  });

  it('deletes at most 500 objects per run', async () => {
    const stale = await uploaded(25 * HOUR_MS);
    const template = (await rowOf(stale)) ?? expect.fail('the seeded upload is missing');
    const copies = Array.from({ length: 500 }, (_, index) => ({
      ...template,
      id: crypto.randomUUID(),
      objectKey: 'bulk/' + String(index),
      state: 'expired',
      objectDeletedAt: null,
    }));
    await database.db.insert(upload).values(copies);

    await expire();

    const rows = await database.db.select().from(upload).where(eq(upload.state, 'expired'));
    expect(rows.filter((row) => row.objectDeletedAt !== null)).toHaveLength(500);
    expect(rows.filter((row) => row.objectDeletedAt === null)).toHaveLength(1);
  });
});
