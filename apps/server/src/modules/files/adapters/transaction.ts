import type { Database } from '../../../db/client';
import { recordAudit } from '../../audit';
import { createChannelScopeReader } from '../../channels';
import { createScopeReader } from '../../servers';
import type { RunInTransaction } from '../domain/ports';
import { createUploadRepo } from './upload-repo';

/** Opens a database transaction with the repositories the files use cases need. */
export function createTransactionRunner(db: Database): RunInTransaction {
  return (work) =>
    db.transaction((tx) =>
      work({
        servers: createScopeReader(tx),
        channels: createChannelScopeReader(tx),
        uploads: createUploadRepo(tx),
        recordAudit: (entry) => recordAudit(tx, entry),
      }),
    );
}
