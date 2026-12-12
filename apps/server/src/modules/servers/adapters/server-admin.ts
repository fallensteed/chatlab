import { and, asc, eq, isNull, sql } from 'drizzle-orm';
import type { Queryable } from '../../../db/client';
import { serverVisibilitySchema } from '@chatlab/contracts';
import { server } from './schema';

export type ServerStatus = 'active' | 'disabled';

/** A server as app admins see it: no content, only its shape and size. */
export interface ServerAdminRow {
  id: string;
  name: string;
  visibility: 'public' | 'invite_only';
  status: ServerStatus;
  createdAt: Date;
  memberCount: number;
}

/** Keyset position in the server list: when the server was created, then id. */
export interface ServerAdminKey {
  createdAt: Date;
  id: string;
}

/** What app administration may do to servers. */
export interface ServerAdmin {
  /** Live servers oldest first, `limit` rows after `after`. */
  list(page: { after: ServerAdminKey | undefined; limit: number }): Promise<ServerAdminRow[]>;
  /** A live (not deleted) server, or null. */
  find(serverId: string): Promise<ServerAdminRow | null>;
  setStatus(serverId: string, status: ServerStatus, now: Date): Promise<void>;
  softDelete(serverId: string, now: Date): Promise<void>;
}

// Written out in full: Drizzle drops table prefixes in a one-table select, which would
// compare the membership's own id and server_id columns.
const activeMembers = sql<number>`(
  select count(*)::int from membership
  where membership.server_id = server.id and membership.state = 'active'
)`;

const adminColumns = {
  id: server.id,
  name: server.name,
  visibility: server.visibility,
  status: server.status,
  createdAt: server.createdAt,
  memberCount: activeMembers,
};

const toAdminRow = (row: {
  id: string;
  name: string;
  visibility: string;
  status: string;
  createdAt: Date;
  memberCount: number;
}): ServerAdminRow => ({
  ...row,
  visibility: serverVisibilitySchema.parse(row.visibility),
  status: row.status === 'disabled' ? 'disabled' : 'active',
});

/** Reads and changes servers for the app-administration module. */
export function createServerAdmin(tx: Queryable): ServerAdmin {
  return {
    async list(page) {
      const { after } = page;
      const rows = await tx
        .select(adminColumns)
        .from(server)
        .where(
          and(
            isNull(server.deletedAt),
            after && sql`(${server.createdAt}, ${server.id}) > (${after.createdAt}, ${after.id})`,
          ),
        )
        .orderBy(asc(server.createdAt), asc(server.id))
        .limit(page.limit);
      return rows.map(toAdminRow);
    },
    async find(serverId) {
      const [row] = await tx
        .select(adminColumns)
        .from(server)
        .where(and(eq(server.id, serverId), isNull(server.deletedAt)));
      return row ? toAdminRow(row) : null;
    },
    async setStatus(serverId, status, now) {
      await tx.update(server).set({ status, updatedAt: now }).where(eq(server.id, serverId));
    },
    async softDelete(serverId, now) {
      await tx
        .update(server)
        .set({ deletedAt: now, updatedAt: now })
        .where(eq(server.id, serverId));
    },
  };
}
