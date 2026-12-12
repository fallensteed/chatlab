import type { Database, Queryable } from '../../../db/client';
import { recordAudit } from '../../audit';
import type { RealtimeBus } from '../../realtime';
import type { RunInTransaction } from '../domain/ports';
import { createInviteRepo } from './invite-repo';
import { createServerRepo } from './server-repo';

/** Opens a database transaction exposing the servers repository, the audit writer and the bus. */
export function createTransactionRunner(
  db: Database,
  bus: RealtimeBus<Queryable>,
): RunInTransaction {
  return (work) =>
    db.transaction((tx) =>
      work({
        servers: createServerRepo(tx),
        invites: createInviteRepo(tx),
        handle: tx,
        recordAudit: (entry) => recordAudit(tx, entry),
        publish: (notification) => bus.publish(tx, notification),
      }),
    );
}
