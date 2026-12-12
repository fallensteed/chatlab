import { notificationSchema, type Notification } from '../domain/notification';
import type { BusHandler, RealtimeBus } from '../domain/ports';

/** A unit of work for the in-memory bus: publishes wait here until `commit`. */
export interface MemoryUnitOfWork {
  commit(): Promise<void>;
  rollback(): void;
}

export interface MemoryBus extends RealtimeBus<MemoryUnitOfWork> {
  begin(): MemoryUnitOfWork;
}

/** Single-process bus for tests and one-replica runs; delivers on commit, never on rollback. */
export function createMemoryBus(): MemoryBus {
  const handlers = new Set<BusHandler>();
  const pending = new WeakMap<MemoryUnitOfWork, Notification[]>();

  async function deliver(notifications: Notification[]): Promise<void> {
    for (const notification of notifications) {
      for (const handler of handlers) await handler.onNotification(notification);
    }
  }

  return {
    begin() {
      const unit: MemoryUnitOfWork = {
        commit: () => deliver(pending.get(unit) ?? []),
        rollback: () => pending.set(unit, []),
      };
      pending.set(unit, []);
      return unit;
    },
    // eslint-disable-next-line @typescript-eslint/require-await -- port is async; a bad ref must reject, not throw
    async publish(unit, notification) {
      pending.get(unit)?.push(notificationSchema.parse(notification));
    },
    subscribe(handler) {
      handlers.add(handler);
      return Promise.resolve(() => {
        handlers.delete(handler);
        return Promise.resolve();
      });
    },
  };
}
