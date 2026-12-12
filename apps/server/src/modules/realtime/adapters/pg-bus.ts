import { sql } from 'drizzle-orm';
import pg from 'pg';
import type { Queryable } from '../../../db/client';
import { notificationSchema, type Notification } from '../domain/notification';
import type { BusHandler, RealtimeBus, Unsubscribe } from '../domain/ports';

const NOTIFY_CHANNEL = 'chatlab_realtime';
const LISTENER_NAME = 'chatlab-realtime-listener';
const DEFAULT_FIRST_DELAY_MS = 1000;
const DEFAULT_MAX_DELAY_MS = 30_000;

export interface PgBusOptions {
  connectionString: string;
  /** Called for a bad payload or a handler that threw; the bus keeps running. */
  onError(error: unknown): void;
  firstReconnectDelayMs?: number;
  maxReconnectDelayMs?: number;
}

/** Bus over PostgreSQL LISTEN/NOTIFY: `pg_notify` inside the transaction, one listener per subscribe. */
export function createPgBus(options: PgBusOptions): RealtimeBus<Queryable> {
  return {
    async publish(tx, notification) {
      const payload = JSON.stringify(notificationSchema.parse(notification));
      await tx.execute(sql`SELECT pg_notify(${NOTIFY_CHANNEL}, ${payload})`);
    },
    async subscribe(handler) {
      const listener = new Listener(options, handler);
      await listener.connect(false);
      return () => listener.stop();
    },
  };
}

/** One dedicated LISTEN connection, kept outside the query pool, that reconnects with backoff. */
class Listener {
  private client: pg.Client | undefined;
  private isStopped = false;
  // Notifications and the reconnect signal run one after another, in arrival order.
  private queue: Promise<void> = Promise.resolve();

  constructor(
    private readonly options: PgBusOptions,
    private readonly handler: BusHandler,
  ) {}

  async connect(isReconnect: boolean): Promise<void> {
    const client = new pg.Client({
      connectionString: this.options.connectionString,
      application_name: LISTENER_NAME,
    });
    client.on('notification', (message) => {
      this.receive(message.payload);
    });
    await client.connect();
    client.on('error', () => undefined); // the 'end' event follows and drives the reconnect
    client.on('end', () => {
      if (this.isRunning()) void this.reconnect();
    });
    this.client = client;
    // Queued before LISTEN so it precedes every notification the new connection sees.
    if (isReconnect) this.enqueue(() => this.handler.onReconnect());
    await client.query(`LISTEN ${NOTIFY_CHANNEL}`);
  }

  readonly stop: Unsubscribe = async () => {
    this.isStopped = true;
    await this.client?.end();
    await this.queue;
  };

  private async reconnect(): Promise<void> {
    const {
      firstReconnectDelayMs = DEFAULT_FIRST_DELAY_MS,
      maxReconnectDelayMs = DEFAULT_MAX_DELAY_MS,
    } = this.options;
    let delay = firstReconnectDelayMs;
    while (this.isRunning()) {
      await new Promise((resolve) => setTimeout(resolve, delay));
      try {
        if (!this.isRunning()) return; // stop() ran while waiting
        await this.connect(true);
        return;
      } catch (error) {
        this.options.onError(error);
        delay = Math.min(delay * 2, maxReconnectDelayMs);
      }
    }
  }

  private isRunning(): boolean {
    return !this.isStopped;
  }

  private receive(payload: string | undefined): void {
    const notification = parsePayload(payload);
    if (!notification) {
      this.options.onError(new Error('invalid bus payload'));
      return;
    }
    this.enqueue(() => this.handler.onNotification(notification));
  }

  private enqueue(work: () => Promise<void> | void): void {
    this.queue = this.queue.then(work).catch((error: unknown) => {
      this.options.onError(error);
    });
  }
}

function parsePayload(payload: string | undefined): Notification | undefined {
  try {
    const result = notificationSchema.safeParse(JSON.parse(payload ?? ''));
    return result.success ? result.data : undefined;
  } catch {
    return undefined;
  }
}
