import { and, asc, count, desc, eq, gt, isNull, or, sql, type SQL } from 'drizzle-orm';
import { memberRoleSchema, serverVisibilitySchema } from '@chatlab/contracts';
import { z } from 'zod';
import type { Queryable } from '../../../db/client';
import { appUser } from '../../identity';
import type {
  JoinedServerRow,
  MemberListRow,
  MembershipRecord,
  PageOf,
  ServerKey,
  ServerRecord,
  ServerRepo,
} from '../domain/ports';
import { membership, server } from './schema';

const serverStatusSchema = z.enum(['active', 'disabled']);
const membershipStateSchema = z.enum(['active', 'left', 'removed', 'banned']);

type ServerRow = Omit<ServerRecord, 'visibility' | 'status'> & {
  visibility: string;
  status: string;
};
type MembershipRow = Omit<MembershipRecord, 'role' | 'state'> & { role: string; state: string };

/** Rows hold text columns guarded by CHECK constraints; parsing makes the types honest. */
const toServer = (row: ServerRow): ServerRecord => ({
  ...row,
  visibility: serverVisibilitySchema.parse(row.visibility),
  status: serverStatusSchema.parse(row.status),
});

const toMembership = (row: MembershipRow): MembershipRecord => ({
  ...row,
  role: memberRoleSchema.parse(row.role),
  state: membershipStateSchema.parse(row.state),
});

const serverColumns = {
  id: server.id,
  name: server.name,
  visibility: server.visibility,
  status: server.status,
  deletedAt: server.deletedAt,
};

const membershipColumns = {
  id: membership.id,
  userId: membership.userId,
  role: membership.role,
  state: membership.state,
};

/** Rows of the sort (name, id) that come strictly after the key. */
const afterServerKey = (key: ServerKey | undefined): SQL | undefined =>
  key && or(gt(server.name, key.name), and(eq(server.name, key.name), gt(server.id, key.id)));

const isListed = and(isNull(server.deletedAt), eq(server.status, 'active'));

function first<Row>(rows: Row[]): Row {
  const [row] = rows;
  if (row === undefined) throw new Error('statement returned no row');
  return row;
}

type Reads = Pick<ServerRepo, 'findServer' | 'findMembership'>;
type Writes = Pick<ServerRepo, 'insertServer' | 'update' | 'softDelete'>;
type Members = Pick<ServerRepo, 'insertOwner' | 'activateMember'>;
type Lists = Pick<ServerRepo, 'listJoined' | 'listPublic'>;

const readsOf = (tx: Queryable): Reads => ({
  async findServer(serverId) {
    const rows = await tx.select(serverColumns).from(server).where(eq(server.id, serverId));
    const row = rows[0];
    return row ? toServer(row) : null;
  },

  async findMembership(serverId, userId) {
    const rows = await tx
      .select(membershipColumns)
      .from(membership)
      .where(and(eq(membership.serverId, serverId), eq(membership.userId, userId)));
    const row = rows[0];
    return row ? toMembership(row) : null;
  },
});

const writesOf = (tx: Queryable): Writes => ({
  async insertServer(input) {
    const rows = await tx
      .insert(server)
      .values({
        name: input.name,
        visibility: input.visibility,
        createdBy: input.createdBy,
        createdAt: input.now,
        updatedAt: input.now,
      })
      .returning(serverColumns);
    return toServer(first(rows));
  },

  async update(serverId, changes, now) {
    const rows = await tx
      .update(server)
      .set({ ...changes, updatedAt: now })
      .where(eq(server.id, serverId))
      .returning(serverColumns);
    return toServer(first(rows));
  },

  async softDelete(serverId, now) {
    await tx.update(server).set({ deletedAt: now, updatedAt: now }).where(eq(server.id, serverId));
  },
});

const listsOf = (tx: Queryable): Lists => ({
  async listPublic(page): Promise<ServerRecord[]> {
    const rows = await tx
      .select(serverColumns)
      .from(server)
      .where(and(isListed, eq(server.visibility, 'public'), afterServerKey(page.after)))
      .orderBy(asc(server.name), asc(server.id))
      .limit(page.limit);
    return rows.map(toServer);
  },

  async listJoined(userId, page): Promise<JoinedServerRow[]> {
    const rows = await tx
      .select({ server: serverColumns, role: membership.role })
      .from(membership)
      .innerJoin(server, eq(server.id, membership.serverId))
      .where(
        and(
          eq(membership.userId, userId),
          eq(membership.state, 'active'),
          isNull(server.deletedAt),
          afterServerKey(page.after),
        ),
      )
      .orderBy(asc(server.name), asc(server.id))
      .limit(page.limit);
    return rows.map((row) => ({
      server: toServer(row.server),
      role: memberRoleSchema.parse(row.role),
    }));
  },
});

const membersOf = (tx: Queryable): Members => ({
  async insertOwner(serverId, userId, now) {
    await tx.insert(membership).values({
      serverId,
      userId,
      role: 'owner',
      state: 'active',
      joinedAt: now,
      updatedAt: now,
    });
  },

  async activateMember(serverId, userId, now) {
    const rows = await tx
      .insert(membership)
      .values({
        serverId,
        userId,
        role: 'member',
        state: 'active',
        joinedAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: [membership.serverId, membership.userId],
        set: { role: 'member', state: 'active', joinedAt: now, updatedAt: now },
      })
      .returning(membershipColumns);
    return toMembership(first(rows));
  },
});

const findActiveMemberOf =
  (tx: Queryable): ServerRepo['findActiveMember'] =>
  async (serverId, userId) => {
    const rows = await tx
      .select({
        userId: membership.userId,
        displayName: appUser.displayName,
        role: membership.role,
      })
      .from(membership)
      .innerJoin(appUser, eq(appUser.id, membership.userId))
      .where(
        and(
          eq(membership.serverId, serverId),
          eq(membership.userId, userId),
          eq(membership.state, 'active'),
        ),
      );
    const row = rows[0];
    return row ? { ...row, role: memberRoleSchema.parse(row.role) } : null;
  };

const memberListOf = (
  tx: Queryable,
): Pick<ServerRepo, 'listActiveMembers' | 'findActiveMember'> => ({
  findActiveMember: findActiveMemberOf(tx),
  async listActiveMembers(serverId, page: PageOf<string>): Promise<MemberListRow[]> {
    const rows = await tx
      .select({
        userId: membership.userId,
        displayName: appUser.displayName,
        role: membership.role,
      })
      .from(membership)
      .innerJoin(appUser, eq(appUser.id, membership.userId))
      .where(
        and(
          eq(membership.serverId, serverId),
          eq(membership.state, 'active'),
          page.after === undefined ? undefined : sql`${membership.userId} > ${page.after}`,
        ),
      )
      .orderBy(asc(membership.userId))
      .limit(page.limit);
    return rows.map((row) => ({ ...row, role: memberRoleSchema.parse(row.role) }));
  },
});

const endsOf = (
  tx: Queryable,
): Pick<ServerRepo, 'countActiveOwners' | 'endMembership' | 'setRole'> => ({
  async countActiveOwners(serverId) {
    const rows = await tx
      .select({ owners: count() })
      .from(membership)
      .where(
        and(
          eq(membership.serverId, serverId),
          eq(membership.role, 'owner'),
          eq(membership.state, 'active'),
        ),
      );
    return first(rows).owners;
  },

  async setRole(serverId, userId, role, now) {
    await tx
      .update(membership)
      .set({ role, updatedAt: now })
      .where(and(eq(membership.serverId, serverId), eq(membership.userId, userId)));
  },

  async endMembership(serverId, userId, end) {
    await tx
      .update(membership)
      .set({ state: end.state, role: 'member', banReason: end.banReason, updatedAt: end.now })
      .where(and(eq(membership.serverId, serverId), eq(membership.userId, userId)));
  },
});

const bansOf = (tx: Queryable): Pick<ServerRepo, 'listBanned'> => ({
  async listBanned(serverId, page) {
    const { after } = page;
    const rows = await tx
      .select({
        userId: membership.userId,
        displayName: appUser.displayName,
        reason: membership.banReason,
        bannedAt: membership.updatedAt,
      })
      .from(membership)
      .innerJoin(appUser, eq(appUser.id, membership.userId))
      .where(
        and(
          eq(membership.serverId, serverId),
          eq(membership.state, 'banned'),
          after &&
            sql`(${membership.updatedAt}, ${membership.userId}) < (${after.bannedAt}, ${after.userId})`,
        ),
      )
      .orderBy(desc(membership.updatedAt), desc(membership.userId))
      .limit(page.limit);
    return rows;
  },
});

/** The servers module's reads and writes of `server` and `membership`. */
export function createServerRepo(tx: Queryable): ServerRepo {
  return {
    ...readsOf(tx),
    ...writesOf(tx),
    ...membersOf(tx),
    ...memberListOf(tx),
    ...listsOf(tx),
    ...endsOf(tx),
    ...bansOf(tx),
  };
}
