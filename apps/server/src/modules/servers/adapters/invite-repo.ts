import { and, desc, eq, lt, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Queryable } from '../../../db/client';
import type { InviteRecord, InviteRepo } from '../domain/ports';
import { invite } from './schema';

const inviteStateSchema = z.enum(['active', 'exhausted', 'expired', 'revoked']);

const inviteColumns = {
  id: invite.id,
  serverId: invite.serverId,
  codeHint: invite.codeHint,
  createdBy: invite.createdBy,
  state: invite.state,
  uses: invite.uses,
  maxUses: invite.maxUses,
  expiresAt: invite.expiresAt,
};

type InviteRow = Omit<InviteRecord, 'state'> & { state: string };

/** The state column is guarded by a CHECK constraint; parsing makes the type honest. */
const toInvite = (row: InviteRow): InviteRecord => ({
  ...row,
  state: inviteStateSchema.parse(row.state),
});

type Reads = Pick<InviteRepo, 'lockByHash' | 'find' | 'list'>;
type Writes = Omit<InviteRepo, keyof Reads>;

const writesOf = (tx: Queryable): Writes => ({
  async insert(input) {
    const [row] = await tx
      .insert(invite)
      .values({
        serverId: input.serverId,
        codeHash: input.codeHash,
        codeHint: input.codeHint,
        createdBy: input.createdBy,
        state: 'active',
        maxUses: input.maxUses,
        expiresAt: input.expiresAt,
        createdAt: input.now,
      })
      .returning(inviteColumns);
    if (row === undefined) throw new Error('statement returned no row');
    return toInvite(row);
  },

  async recordUse(inviteId, state, now) {
    await tx
      .update(invite)
      .set({
        uses: sql`${invite.uses} + 1`,
        state,
        endedAt: state === 'active' ? null : now,
      })
      .where(eq(invite.id, inviteId));
  },

  async end(inviteId, state, now) {
    await tx.update(invite).set({ state, endedAt: now }).where(eq(invite.id, inviteId));
  },
});

const readsOf = (tx: Queryable): Reads => ({
  async lockByHash(codeHash) {
    const [row] = await tx
      .select(inviteColumns)
      .from(invite)
      .where(eq(invite.codeHash, codeHash))
      .for('update');
    return row ? toInvite(row) : null;
  },

  async find(serverId, inviteId) {
    const [row] = await tx
      .select(inviteColumns)
      .from(invite)
      .where(and(eq(invite.serverId, serverId), eq(invite.id, inviteId)));
    return row ? toInvite(row) : null;
  },

  async list(serverId, page) {
    const rows = await tx
      .select(inviteColumns)
      .from(invite)
      .where(and(eq(invite.serverId, serverId), page.after ? lt(invite.id, page.after) : undefined))
      .orderBy(desc(invite.id))
      .limit(page.limit);
    return rows.map(toInvite);
  },
});

/** The servers module's reads and writes of `invite`. */
export function createInviteRepo(tx: Queryable): InviteRepo {
  return { ...readsOf(tx), ...writesOf(tx) };
}
