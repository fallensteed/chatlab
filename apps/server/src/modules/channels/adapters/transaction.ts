import type { Database, Queryable } from '../../../db/client';
import { recordAudit } from '../../audit';
import type { RealtimeBus } from '../../realtime';
import { createScopeReader } from '../../servers';
import type { RunInTransaction } from '../domain/ports';
import { createChannelRepo } from './channel-repo';

/** Opens a database transaction exposing the channel repository, server facts, audit and the bus. */
export function createTransactionRunner(
  db: Database,
  bus: RealtimeBus<Queryable>,
): RunInTransaction {
  return (work) =>
    db.transaction((tx) =>
      work({
        servers: createScopeReader(tx),
        channels: createChannelRepo(tx),
        recordAudit: (entry) => recordAudit(tx, entry),
        publish: (notification) => bus.publish(tx, notification),
      }),
    );
}
