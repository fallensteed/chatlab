import type { Database } from '../../../db/client';
import { recordAudit } from '../../audit';
import type { RunInTransaction } from '../domain/ports';
import { createSessionRepo } from './session-repo';
import { createUserRepo } from './user-repo';

/** Opens a database transaction exposing the identity repositories and the audit writer. */
export function createTransactionRunner(db: Database): RunInTransaction {
  return (work) =>
    db.transaction((tx) =>
      work({
        users: createUserRepo(tx),
        sessions: createSessionRepo(tx),
        recordAudit: (entry) => recordAudit(tx, entry),
      }),
    );
}
