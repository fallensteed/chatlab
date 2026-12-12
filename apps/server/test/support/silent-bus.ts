import type { Queryable } from '../../src/db/client';
import type { RealtimeBus } from '../../src/modules/realtime';

/** A bus that delivers nothing, for tests that do not look at realtime events. */
export const silentBus: RealtimeBus<Queryable> = {
  publish: () => Promise.resolve(),
  subscribe: () => Promise.resolve(() => Promise.resolve()),
};
