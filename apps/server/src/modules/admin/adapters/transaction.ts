import type { Database, Queryable } from '../../../db/client';
import { recordAudit } from '../../audit';
import { findUser, listUsers, revokeAllSessionsOf, setUserStatus } from '../../identity';
import type { RealtimeBus } from '../../realtime';
import { createServerAdmin } from '../../servers';
import type { RunInTransaction } from '../domain/ports';
import { createSettingsRepo } from './settings-repo';

/** Opens a database transaction exposing what app administration needs of other modules. */
export function createTransactionRunner(
  db: Database,
  bus: RealtimeBus<Queryable>,
): RunInTransaction {
  return (work) =>
    db.transaction((tx) =>
      work({
        users: {
          list: (page) => listUsers(tx, page),
          find: (userId) => findUser(tx, userId),
          setStatus: (userId, status, now) => setUserStatus(tx, userId, status, now),
          revokeAllSessionsOf: (userId, now) => revokeAllSessionsOf(tx, userId, now),
        },
        servers: createServerAdmin(tx),
        settings: createSettingsRepo(tx),
        recordAudit: (entry) => recordAudit(tx, entry),
        publish: (notification) => bus.publish(tx, notification),
      }),
    );
}
