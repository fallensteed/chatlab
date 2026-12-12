import pg from 'pg';
import { describe, expect, it, vi } from 'vitest';
import { createPgBus, type BusHandler, type Notification } from '../../../src/modules/realtime';
import { databaseUrl, workerDatabaseName, useTestDatabase } from '../../support/db';

const database = useTestDatabase();
const ref: Notification = {
  scope: 'user',
  type: 'readStateUpdated',
  userId: '00000000-0000-4000-8000-000000000001',
};

function busUnderTest(onError: (error: unknown) => void = () => undefined) {
  const name = workerDatabaseName(process.env['VITEST_POOL_ID'] ?? '1');
  const connectionString = databaseUrl(database.adminUrl, name);
  return {
    connectionString,
    bus: createPgBus({
      connectionString,
      onError,
      firstReconnectDelayMs: 20,
      maxReconnectDelayMs: 40,
    }),
  };
}

function recorder(): { events: string[]; handler: BusHandler } {
  const events: string[] = [];
  return {
    events,
    handler: {
      onNotification: (n) => {
        events.push(`n:${n.type}`);
      },
      onReconnect: () => {
        events.push('reconnect');
      },
    },
  };
}

describe('pg bus', () => {
  it('delivers a committed publish once to every subscriber and nothing on rollback', async () => {
    const { bus } = busUnderTest();
    const first = recorder();
    const second = recorder();
    const stops = [await bus.subscribe(first.handler), await bus.subscribe(second.handler)];

    await database.db.transaction(async (tx) => {
      await bus.publish(tx, ref);
    });
    await database.db
      .transaction(async (tx) => {
        await bus.publish(tx, { ...ref, type: 'rolledBack' });
        throw new Error('rollback');
      })
      .catch(() => undefined);

    await vi.waitFor(() => {
      expect(first.events).toEqual(['n:readStateUpdated']);
    });
    await vi.waitFor(() => {
      expect(second.events).toEqual(['n:readStateUpdated']);
    });
    await Promise.all(stops.map((stop) => stop()));
  });

  it('reconnects after the listen connection is terminated and signals onReconnect first', async () => {
    const { bus, connectionString } = busUnderTest();
    const { events, handler } = recorder();
    const stop = await bus.subscribe(handler);

    const admin = new pg.Client({ connectionString });
    await admin.connect();
    await admin.query(
      "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE application_name = 'chatlab-realtime-listener' AND datname = current_database()",
    );
    await admin.end();
    await vi.waitFor(() => {
      expect(events).toEqual(['reconnect']);
    });
    await database.db.transaction(async (tx) => {
      await bus.publish(tx, ref);
    });

    await vi.waitFor(() => {
      expect(events).toEqual(['reconnect', 'n:readStateUpdated']);
    });
    await stop();
  });

  it('reports a handler failure and keeps delivering', async () => {
    const errors: unknown[] = [];
    const { bus } = busUnderTest((error) => {
      errors.push(error);
    });
    const seen: string[] = [];
    const stop = await bus.subscribe({
      onNotification: (n) => {
        seen.push(n.type);
        if (n.type === 'boom') throw new Error('handler failed');
      },
      onReconnect: () => undefined,
    });

    await database.db.transaction(async (tx) => {
      await bus.publish(tx, { ...ref, type: 'boom' });
    });
    await database.db.transaction(async (tx) => {
      await bus.publish(tx, ref);
    });

    await vi.waitFor(() => {
      expect(seen).toEqual(['boom', 'readStateUpdated']);
    });
    expect(errors).toHaveLength(1);
    await stop();
  });

  it('reports a malformed payload and keeps listening', async () => {
    const errors: unknown[] = [];
    const { bus, connectionString } = busUnderTest((error) => {
      errors.push(error);
    });
    const { events, handler } = recorder();
    const stop = await bus.subscribe(handler);

    const sender = new pg.Client({ connectionString });
    await sender.connect();
    await sender.query("SELECT pg_notify('chatlab_realtime', 'not json')");
    await sender.end();
    await database.db.transaction(async (tx) => {
      await bus.publish(tx, ref);
    });

    await vi.waitFor(() => {
      expect(events).toEqual(['n:readStateUpdated']);
    });
    expect(errors).toHaveLength(1);
    await stop();
  });

  it('refuses a ref with content before sending', async () => {
    const { bus } = busUnderTest();

    await expect(
      database.db.transaction((tx) => bus.publish(tx, { ...ref, body: 'hi' } as Notification)),
    ).rejects.toThrow();
  });
});
