import type { Database } from '../../../db/client';
import { recordAudit } from '../../audit';
import { createScopeReader } from '../../servers';
import type { RunInTransaction } from '../domain/ports';
import { createChannelRepo } from './channel-repo';

/** Opens a database transaction exposing the channel repository, server facts and audit. */
export function createTransactionRunner(db: Database): RunInTransaction {
  return (work) =>
    db.transaction((tx) =>
      work({
        servers: createScopeReader(tx),
        channels: createChannelRepo(tx),
        recordAudit: (entry) => recordAudit(tx, entry),
      }),
    );
}
