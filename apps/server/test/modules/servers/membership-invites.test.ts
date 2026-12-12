import { silentBus } from '../../support/silent-bus';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { and, eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { auditEntry } from '../../../src/modules/audit/adapters/schema';
import { appUser, createIdentity } from '../../../src/modules/identity';
import type { OidcClient } from '../../../src/modules/identity/domain/ports';
import { createServers, type MembershipEndedHook } from '../../../src/modules/servers';
import { createTransactionRunner } from '../../../src/modules/servers/adapters/transaction';
import { invite, membership } from '../../../src/modules/servers/adapters/schema';
import type { Caller, ServersDependencies } from '../../../src/modules/servers/domain/ports';
import { banMember } from '../../../src/modules/servers/domain/use-cases/ban';
import { removeMember } from '../../../src/modules/servers/domain/use-cases/remove';
import { closeTestApps, PUBLIC_ORIGIN, testApp } from '../../support/app';
import { useTestDatabase } from '../../support/db';

const ISSUER = 'https://issuer.example';
const COOKIE = 'chatlab_session';
const ACCEPT_LIMIT = 10;

const unusedOidc: OidcClient = {
  authorizationUrl: () => Promise.reject(new Error('OIDC is not used in these tests')),
  exchange: () => Promise.reject(new Error('OIDC is not used in these tests')),
};

interface ErrorBody {
  error: { code: string };
}
const codeOf = (body: unknown): string => (body as ErrorBody).error.code;

describe('membership end and invites', () => {
  const database = useTestDatabase();
  let app: FastifyInstance;
  let hookCalls: [string, string][];
  let hookFails: boolean;
  let signIn: (name: string) => Promise<string>;
  let now: Date;

  const hook: MembershipEndedHook = {
    membershipEnded: (_tx, serverId, userId) => {
      hookCalls.push([serverId, userId]);
      return hookFails ? Promise.reject(new Error('hook failed')) : Promise.resolve();
    },
  };

  beforeEach(async () => {
    hookCalls = [];
    hookFails = false;
    now = new Date('2026-03-01T12:00:00Z');
    const identity = createIdentity(database.db, {
      bus: silentBus,
      appAdmin: { subjects: [] },
      oidc: unusedOidc,
    });
    const servers = createServers(database.db, {
      bus: silentBus,
      creationPolicy: { current: () => Promise.resolve('everyone') },
      membershipEndedHook: hook,
      inviteAcceptRateLimitPerMinute: ACCEPT_LIMIT,
      now: () => now,
      requireSession: identity.requireSession,
      sessionOf: identity.sessionOf,
    });
    app = await testApp({
      routes: (instance) => {
        servers.registerRoutes(instance);
      },
    });
    signIn = async (name) => {
      const result = await identity.signInUser({
        issuer: ISSUER,
        subject: name,
        claims: { name },
        requestId: 'test',
        sourceAddress: '127.0.0.1',
      });
      if (!result.ok) throw new Error('sign-in failed');
      return result.token;
    };
  });
  afterEach(closeTestApps);

  async function call(
    token: string,
    method: 'GET' | 'POST' | 'DELETE',
    url: string,
    payload?: object,
  ) {
    const response = await app.inject({
      method,
      url,
      headers: { cookie: `${COOKIE}=${token}`, origin: PUBLIC_ORIGIN },
      ...(payload && { payload }),
    });
    return {
      status: response.statusCode,
      body: (response.body ? JSON.parse(response.body) : null) as unknown,
    };
  }

  const userId = async (displayName: string): Promise<string> => {
    const [user] = await database.db
      .select()
      .from(appUser)
      .where(eq(appUser.displayName, displayName));
    return user?.id ?? '';
  };
  const setRole = async (serverId: string, name: string, role: string) => {
    await database.db
      .update(membership)
      .set({ role })
      .where(and(eq(membership.serverId, serverId), eq(membership.userId, await userId(name))));
  };
  const stateOf = async (serverId: string, name: string) => {
    const [row] = await database.db
      .select()
      .from(membership)
      .where(and(eq(membership.serverId, serverId), eq(membership.userId, await userId(name))));
    return row;
  };
  const auditActions = async (serverId: string) =>
    (await database.db.select().from(auditEntry).where(eq(auditEntry.serverId, serverId))).map(
      (entry) => entry.action,
    );
  const caller = async (name: string): Promise<Caller> => ({
    userId: await userId(name),
    displayName: name,
    userStatus: 'active',
    isAppAdmin: false,
    requestId: 'test',
  });
  const dependencies = (): ServersDependencies => ({
    inTransaction: createTransactionRunner(database.db, silentBus),
    creationPolicy: { current: () => Promise.resolve('everyone') },
    membershipEndedHook: hook,
    randomBytes: () => new Uint8Array(16),
    now: () => now,
  });

  /** A public server owned by ada, with the named users joined as members. */
  async function serverWith(...members: string[]): Promise<{ serverId: string; ada: string }> {
    const ada = await signIn('ada');
    const created = await call(ada, 'POST', '/api/servers', { name: 'Lab', visibility: 'public' });
    const serverId = (created.body as { id: string }).id;
    for (const name of members) {
      await call(await signIn(name), 'POST', `/api/servers/${serverId}/join`);
    }
    return { serverId, ada };
  }
  const newInvite = async (token: string, serverId: string, body: object = {}) => {
    const created = await call(token, 'POST', `/api/servers/${serverId}/invites`, body);
    return created.body as { id: string; code: string };
  };

  describe('leave', () => {
    it('refuses the only owner with LAST_OWNER, and lets an owner leave once there is a second', async () => {
      const { serverId, ada } = await serverWith('bo');
      const refused = await call(ada, 'DELETE', `/api/servers/${serverId}/members/me`);
      await setRole(serverId, 'bo', 'owner');
      const allowed = await call(ada, 'DELETE', `/api/servers/${serverId}/members/me`);

      expect([refused.status, codeOf(refused.body), allowed.status]).toEqual([
        409,
        'LAST_OWNER',
        204,
      ]);
      expect(await stateOf(serverId, 'ada')).toMatchObject({ state: 'left', role: 'member' });
    });

    it('calls the hook once inside the leave and audits it', async () => {
      const { serverId } = await serverWith('bo');
      const bo = await signIn('bo');

      const left = await call(bo, 'DELETE', `/api/servers/${serverId}/members/me`);

      expect(left.status).toBe(204);
      expect(hookCalls).toEqual([[serverId, await userId('bo')]]);
      expect(await auditActions(serverId)).toContain('member.leave');
    });

    it('keeps the membership active and writes no audit entry when the hook throws', async () => {
      const { serverId } = await serverWith('bo');
      hookFails = true;

      const left = await call(await signIn('bo'), 'DELETE', `/api/servers/${serverId}/members/me`);

      expect(left.status).toBe(500);
      expect(await stateOf(serverId, 'bo')).toMatchObject({ state: 'active' });
      expect(await auditActions(serverId)).not.toContain('member.leave');
    });

    it('answers NOT_FOUND for someone who is not a member', async () => {
      const { serverId } = await serverWith();
      const left = await call(await signIn('bo'), 'DELETE', `/api/servers/${serverId}/members/me`);
      expect(left.status).toBe(404);
    });
  });

  describe('remove and ban use cases', () => {
    it('remove moves an active member to removed, calls the hook once and audits', async () => {
      const { serverId } = await serverWith('bo');
      const deps = dependencies();

      await removeMember(deps, await caller('ada'), serverId, await userId('bo'));

      expect(await stateOf(serverId, 'bo')).toMatchObject({ state: 'removed', role: 'member' });
      expect(hookCalls).toEqual([[serverId, await userId('bo')]]);
      expect(await auditActions(serverId)).toContain('member.remove');
    });

    it('ban stores the reason and refuses a rejoin with BANNED', async () => {
      const { serverId } = await serverWith('bo');
      const bo = await signIn('bo');

      await banMember(dependencies(), await caller('ada'), serverId, await userId('bo'), 'spam');
      const rejoin = await call(bo, 'POST', `/api/servers/${serverId}/join`);

      expect(await stateOf(serverId, 'bo')).toMatchObject({ state: 'banned', banReason: 'spam' });
      expect(hookCalls).toHaveLength(1);
      expect([rejoin.status, codeOf(rejoin.body)]).toEqual([403, 'BANNED']);
    });

    it('ban of a former member does not call the hook; remove of a banned member is refused', async () => {
      const { serverId } = await serverWith('bo');
      await call(await signIn('bo'), 'DELETE', `/api/servers/${serverId}/members/me`);
      hookCalls = [];
      const ada = await caller('ada');
      const bo = await userId('bo');

      await banMember(dependencies(), ada, serverId, bo);
      const again = removeMember(dependencies(), ada, serverId, bo);

      expect(hookCalls).toEqual([]);
      await expect(again).rejects.toMatchObject({ code: 'NOT_FOUND' });
    });

    it('leaves an unknown target and a self-ban refused', async () => {
      const { serverId } = await serverWith();
      const ada = await caller('ada');
      await signIn('cy');

      await expect(
        removeMember(dependencies(), ada, serverId, await userId('cy')),
      ).rejects.toMatchObject({ code: 'NOT_FOUND' });
      await expect(banMember(dependencies(), ada, serverId, ada.userId)).rejects.toMatchObject({
        code: 'FORBIDDEN',
      });
    });
  });

  describe('createServers', () => {
    it('throws at construction without a membership-ended hook', () => {
      const missing = {
        creationPolicy: { current: () => Promise.resolve('everyone' as const) },
        inviteAcceptRateLimitPerMinute: ACCEPT_LIMIT,
        requireSession: () => Promise.resolve(),
        sessionOf: () => {
          throw new Error('unused');
        },
      } as unknown as Parameters<typeof createServers>[1];

      expect(() => createServers(database.db, missing)).toThrow(/membershipEndedHook/);
    });
  });

  describe('invites', () => {
    it('returns a 22 character code once; list and the database hold no code', async () => {
      const { serverId, ada } = await serverWith();

      const created = await newInvite(ada, serverId, { maxUses: 3 });
      const listed = await call(ada, 'GET', `/api/servers/${serverId}/invites`);
      const [stored] = await database.db.select().from(invite);

      expect(created.code).toMatch(/^[A-Za-z0-9_-]{22}$/);
      expect(listed.body).toMatchObject({
        items: [{ id: created.id, codeHint: created.code.slice(0, 4), uses: 0, maxUses: 3 }],
        nextCursor: null,
      });
      expect(JSON.stringify(listed.body)).not.toContain(created.code);
      expect(stored?.codeHash.toString('base64url')).not.toBe(created.code);
      expect(await auditActions(serverId)).toContain('invite.create');
    });

    it('lists newest first in pages', async () => {
      const { serverId, ada } = await serverWith();
      const older = await newInvite(ada, serverId);
      const newer = await newInvite(ada, serverId);

      const first = await call(ada, 'GET', `/api/servers/${serverId}/invites?limit=1`);
      const next = (first.body as { nextCursor: string }).nextCursor;
      const second = await call(
        ada,
        'GET',
        `/api/servers/${serverId}/invites?limit=1&cursor=${next}`,
      );

      expect(first.body).toMatchObject({ items: [{ id: newer.id }] });
      expect(second.body).toMatchObject({ items: [{ id: older.id }], nextCursor: null });
    });

    it('refuses a plain member creating or listing invites', async () => {
      const { serverId } = await serverWith('bo');
      const bo = await signIn('bo');
      const made = await call(bo, 'POST', `/api/servers/${serverId}/invites`, {});
      const listed = await call(bo, 'GET', `/api/servers/${serverId}/invites`);
      expect([made.status, listed.status]).toEqual([403, 403]);
    });

    it('joins the accepter, then exhausts on the last use', async () => {
      const { serverId, ada } = await serverWith();
      const { code, id } = await newInvite(ada, serverId, { maxUses: 2 });
      await signIn('bo');
      await signIn('cy');

      const first = await call(await signIn('bo'), 'POST', '/api/invites/accept', { code });
      const second = await call(await signIn('cy'), 'POST', '/api/invites/accept', { code });
      const [row] = await database.db.select().from(invite).where(eq(invite.id, id));

      expect(first.body).toMatchObject({
        server: { id: serverId },
        member: { displayName: 'bo', role: 'member' },
      });
      expect(second.status).toBe(200);
      expect(row).toMatchObject({ uses: 2, state: 'exhausted' });
      expect(row?.endedAt).not.toBeNull();
      expect(await auditActions(serverId)).toContain('invite.accept');
    });

    it('leaves an existing member unchanged and does not count a use', async () => {
      const { serverId, ada } = await serverWith();
      const { code, id } = await newInvite(ada, serverId, { maxUses: 5 });
      const audits = (await auditActions(serverId)).length;

      const accepted = await call(ada, 'POST', '/api/invites/accept', { code });
      const [row] = await database.db.select().from(invite).where(eq(invite.id, id));

      expect(accepted.body).toMatchObject({ member: { role: 'owner' } });
      expect(row).toMatchObject({ uses: 0, state: 'active' });
      expect(await auditActions(serverId)).toHaveLength(audits);
    });

    it('lets a former member accept again', async () => {
      const { serverId, ada } = await serverWith('bo');
      const bo = await signIn('bo');
      await call(bo, 'DELETE', `/api/servers/${serverId}/members/me`);
      const { code } = await newInvite(ada, serverId);

      const accepted = await call(bo, 'POST', '/api/invites/accept', { code });

      expect(accepted.status).toBe(200);
      expect(await stateOf(serverId, 'bo')).toMatchObject({ state: 'active' });
    });

    it('answers expired, exhausted, revoked and unknown codes with the same INVITE_INVALID', async () => {
      const { serverId, ada } = await serverWith();
      const bo = await signIn('bo');
      const expired = await newInvite(ada, serverId, { expiresInHours: 1 });
      const exhausted = await newInvite(ada, serverId, { maxUses: 1 });
      const revoked = await newInvite(ada, serverId);
      await call(await signIn('cy'), 'POST', '/api/invites/accept', { code: exhausted.code });
      await call(ada, 'DELETE', `/api/servers/${serverId}/invites/${revoked.id}`);
      now = new Date(now.getTime() + 2 * 3_600_000);

      const answers = [];
      for (const code of [expired.code, exhausted.code, revoked.code, 'unknown-code']) {
        answers.push(await call(bo, 'POST', '/api/invites/accept', { code }));
      }
      const [expiredRow] = await database.db.select().from(invite).where(eq(invite.id, expired.id));

      expect(new Set(answers.map((answer) => answer.status))).toEqual(new Set([410]));
      expect(
        new Set(answers.map((answer) => JSON.stringify((answer.body as ErrorBody).error.code))),
      ).toHaveLength(1);
      expect(
        new Set(
          answers.map((answer) => (answer.body as { error: { message: string } }).error.message),
        ).size,
      ).toBe(1);
      expect(expiredRow?.state).toBe('expired');
      expect(await stateOf(serverId, 'bo')).toBeUndefined();
    });

    it('answers BANNED for a banned user with a valid code', async () => {
      const { serverId, ada } = await serverWith('bo');
      await banMember(dependencies(), await caller('ada'), serverId, await userId('bo'));
      const { code } = await newInvite(ada, serverId);

      const accepted = await call(await signIn('bo'), 'POST', '/api/invites/accept', { code });

      expect([accepted.status, codeOf(accepted.body)]).toEqual([403, 'BANNED']);
    });

    it('lets a moderator revoke only invites they created', async () => {
      const { serverId, ada } = await serverWith('mo');
      await setRole(serverId, 'mo', 'moderator');
      const mo = await signIn('mo');
      const adas = await newInvite(ada, serverId);
      const mos = await newInvite(mo, serverId);

      const refused = await call(mo, 'DELETE', `/api/servers/${serverId}/invites/${adas.id}`);
      const allowed = await call(mo, 'DELETE', `/api/servers/${serverId}/invites/${mos.id}`);
      const again = await call(mo, 'DELETE', `/api/servers/${serverId}/invites/${mos.id}`);

      expect([refused.status, allowed.status, again.status]).toEqual([403, 204, 404]);
      expect(await auditActions(serverId)).toContain('invite.revoke');
    });

    it('answers the 11th accept within a minute from one user with RATE_LIMITED', async () => {
      const { serverId, ada } = await serverWith();
      const { code } = await newInvite(ada, serverId);
      const bo = await signIn('bo');

      const statuses: number[] = [];
      for (let attempt = 0; attempt <= ACCEPT_LIMIT; attempt += 1) {
        statuses.push((await call(bo, 'POST', '/api/invites/accept', { code })).status);
      }
      now = new Date(now.getTime() + 61_000);
      const later = await call(bo, 'POST', '/api/invites/accept', { code });

      expect(statuses.slice(0, ACCEPT_LIMIT)).toEqual(Array(ACCEPT_LIMIT).fill(200));
      expect(statuses.at(-1)).toBe(429);
      expect(later.status).toBe(200);
    });
  });
});
