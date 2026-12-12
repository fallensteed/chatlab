import type { Database, Queryable } from '../../../db/client';
import { recordAudit } from '../../audit';
import { createChannelScopeReader } from '../../channels';
import type { RealtimeBus } from '../../realtime';
import { createScopeReader } from '../../servers';
import type { AttachmentStore, RunInTransaction } from '../domain/ports';
import { createMessageRepo } from './message-repo';
import { createReadStateRepo } from './read-state-repo';

/** Opens a database transaction that also publishes to the bus, so both commit or neither does. */
export function createTransactionRunner(
  db: Database,
  bus: RealtimeBus<Queryable>,
  attachments: (tx: Queryable) => AttachmentStore,
): RunInTransaction {
  return (work) =>
    db.transaction((tx) =>
      work({
        servers: createScopeReader(tx),
        channels: createChannelScopeReader(tx),
        messages: createMessageRepo(tx),
        readState: createReadStateRepo(tx),
        attachments: attachments(tx),
        recordAudit: (entry) => recordAudit(tx, entry),
        publish: (notification) => bus.publish(tx, notification),
      }),
    );
}
