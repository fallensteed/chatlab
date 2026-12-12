import type { Database } from '../../../db/client';
import { recordAudit } from '../../audit';
import type { RunInTransaction } from '../domain/ports';
import { createInviteRepo } from './invite-repo';
import { createServerRepo } from './server-repo';

/** Opens a database transaction exposing the servers repository and the audit writer. */
export function createTransactionRunner(db: Database): RunInTransaction {
  return (work) =>
    db.transaction((tx) =>
      work({
        servers: createServerRepo(tx),
        invites: createInviteRepo(tx),
        handle: tx,
        recordAudit: (entry) => recordAudit(tx, entry),
      }),
    );
}
