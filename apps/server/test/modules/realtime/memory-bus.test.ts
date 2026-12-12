import { describe, expect, it } from 'vitest';
import { createMemoryBus, type Notification } from '../../../src/modules/realtime';

const ref: Notification = {
  scope: 'user',
  type: 'readStateUpdated',
  userId: '00000000-0000-4000-8000-000000000001',
};

function subscribed() {
  const bus = createMemoryBus();
  const received: Notification[] = [];
  const handler = {
    onNotification: (n: Notification) => {
      received.push(n);
    },
    onReconnect: () => undefined,
  };
  return { bus, received, handler };
}

describe('memory bus', () => {
  it('delivers on commit and not before', async () => {
    const { bus, received, handler } = subscribed();
    await bus.subscribe(handler);
    const unit = bus.begin();

    await bus.publish(unit, ref);
    expect(received).toEqual([]);
    await unit.commit();

    expect(received).toEqual([ref]);
  });

  it('drops the notification on rollback', async () => {
    const { bus, received, handler } = subscribed();
    await bus.subscribe(handler);
    const unit = bus.begin();

    await bus.publish(unit, ref);
    unit.rollback();
    await unit.commit();

    expect(received).toEqual([]);
  });

  it('stops delivering after unsubscribe', async () => {
    const { bus, received, handler } = subscribed();
    const unsubscribe = await bus.subscribe(handler);
    await unsubscribe();
    const unit = bus.begin();

    await bus.publish(unit, ref);
    await unit.commit();

    expect(received).toEqual([]);
  });

  it('refuses a ref with content before queueing it', async () => {
    const { bus } = subscribed();

    await expect(
      bus.publish(bus.begin(), { ...ref, body: 'hi' } as Notification),
    ).rejects.toThrow();
  });
});
