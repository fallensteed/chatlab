import type { Notification } from '../../realtime';
import type { AuditEntryInput } from '../../audit';
import type { ServerAdmin } from '../../servers';
import type { UserAdminRow, UserListKey } from '../../identity';

export type ServerCreation = 'everyone' | 'app_admins';

/** What app administration may do to users; identity owns the rows. */
export interface UserAdmin {
  list(page: { after: UserListKey | undefined; limit: number }): Promise<UserAdminRow[]>;
  find(userId: string): Promise<UserAdminRow | null>;
  setStatus(userId: string, status: 'active' | 'disabled', now: Date): Promise<void>;
  revokeAllSessionsOf(userId: string, now: Date): Promise<void>;
}

/** The AppSetting rows. */
export interface SettingsRepo {
  /** The server-creation policy; "everyone" until an app admin sets it. */
  readServerCreation(): Promise<ServerCreation>;
  writeServerCreation(value: ServerCreation, updatedBy: string, now: Date): Promise<void>;
}

/** The repositories, audit writer and bus of one database transaction. */
export interface AdminTransaction {
  users: UserAdmin;
  servers: ServerAdmin;
  settings: SettingsRepo;
  recordAudit(entry: AuditEntryInput): Promise<void>;
  /** Sends a bus reference that is delivered only if this transaction commits. */
  publish(notification: Notification): Promise<void>;
}

export type RunInTransaction = <T>(work: (tx: AdminTransaction) => Promise<T>) => Promise<T>;

export interface AdminDependencies {
  inTransaction: RunInTransaction;
  now: () => Date;
}
