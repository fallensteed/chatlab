import type { Database, Queryable } from '../../../db/client';
import { recordAudit } from '../../audit';
import type { RealtimeBus } from '../../realtime';
import type { RunInTransaction } from '../domain/ports';
import { createSessionRepo } from './session-repo';
import { createUserRepo } from './user-repo';

/** Opens a database transaction exposing the identity repositories, the audit writer and the bus. */
export function createTransactionRunner(
  db: Database,
  bus: RealtimeBus<Queryable>,
): RunInTransaction {
  return (work) =>
    db.transaction((tx) =>
      work({
        users: createUserRepo(tx),
        sessions: createSessionRepo(tx),
        recordAudit: (entry) => recordAudit(tx, entry),
        publish: (notification) => bus.publish(tx, notification),
      }),
    );
}
