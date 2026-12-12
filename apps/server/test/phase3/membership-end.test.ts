import { silentBus } from '../support/silent-bus';
import { createReadStateReader } from '../../src/modules/messaging';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { createChannels } from '../../src/modules/channels';
import { createServerRepo } from '../../src/modules/servers/adapters/server-repo';
import { createTransactionRunner } from '../../src/modules/servers/adapters/transaction';
import { membership } from '../../src/modules/servers/adapters/schema';
import { banMember } from '../../src/modules/servers/domain/use-cases/ban';
import { removeMember } from '../../src/modules/servers/domain/use-cases/remove';
import type { Caller, ServersDependencies } from '../../src/modules/servers/domain/ports';
import { closeTestApps } from '../support/app';
import { useTestDatabase } from '../support/db';
import { wiredWorld } from '../support/two-servers';

describe('membership end and private channels', () => {
  const database = useTestDatabase();
  let world: Awaited<ReturnType<typeof wiredWorld>>;
  beforeEach(async () => {
    world = await wiredWorld(database.db);
  });
  afterEach(closeTestApps);

  const deps = (hook: ServersDependencies['membershipEndedHook']): ServersDependencies => ({
    inTransaction: createTransactionRunner(database.db, silentBus),
    creationPolicy: { current: () => Promise.resolve('everyone') },
    membershipEndedHook: hook,
    randomBytes: (size) => Buffer.alloc(size, 1),
    now: () => new Date(),
  });
  const realHook = () =>
    createChannels(database.db, {
      bus: silentBus,
      channelWriteRateLimitPerMinute: 5,
      readState: createReadStateReader(database.db),
      requireSession: () => Promise.resolve(),
      sessionOf: () => {
        throw new Error('unused');
      },
    }).membershipEndedHook;

  async function ownerCaller(name: string): Promise<Caller> {
    return {
      userId: await world.userId(name),
      displayName: name,
      userStatus: 'active',
      isAppAdmin: false,
      requestId: 'test',
    };
  }

  /** Server with owner ada and member bo; bo is in the private channel "vault". */
  async function setup() {
    const created = await world.call('ada', 'POST', '/api/servers', {
      name: 'Lab',
      visibility: 'public',
    });
    const serverId = world.idOf(created);
    await world.call('bo', 'POST', `/api/servers/${serverId}/join`);
    const vault = world.idOf(
      await world.call('ada', 'POST', `/api/servers/${serverId}/channels`, {
        name: 'vault',
        visibility: 'private',
      }),
    );
    await world.call('ada', 'PUT', `/api/channels/${vault}/members/${await world.userId('bo')}`);
    const invite = await world.call('ada', 'POST', `/api/servers/${serverId}/invites`, {});
    return { serverId, vault, code: String(invite.body?.['code']) };
  }
  const visibleNames = async (who: string, serverId: string): Promise<string[]> => {
    const listed = await world.call(who, 'GET', `/api/servers/${serverId}/channels`);
    return (listed.body?.['items'] as { name: string }[]).map((item) => item.name);
  };

  const ending = {
    leave: (serverId: string) => world.call('bo', 'DELETE', `/api/servers/${serverId}/members/me`),
    remove: async (serverId: string) =>
      removeMember(deps(realHook()), await ownerCaller('ada'), serverId, await world.userId('bo')),
    ban: async (serverId: string) =>
      banMember(deps(realHook()), await ownerCaller('ada'), serverId, await world.userId('bo')),
  };

  it.each(['leave', 'remove', 'ban'] as const)(
    'shows no private channel after %s and a rejoin by directory',
    async (how) => {
      const { serverId } = await setup();
      expect(await visibleNames('bo', serverId)).toContain('vault');

      await ending[how](serverId);
      if (how === 'ban') {
        const repo = createServerRepo(database.db);
        const bo = await world.userId('bo');
        await repo.endMembership(serverId, bo, {
          state: 'removed',
          banReason: null,
          now: new Date(),
        });
      }
      const rejoin = await world.call('bo', 'POST', `/api/servers/${serverId}/join`);

      expect(rejoin.status).toBe(200);
      expect(await visibleNames('bo', serverId)).not.toContain('vault');
    },
  );

  it('shows no private channel after leaving and rejoining by invite', async () => {
    const { serverId, code } = await setup();
    await ending.leave(serverId);

    const accepted = await world.call('bo', 'POST', '/api/invites/accept', { code });

    expect(accepted.status).toBe(200);
    expect(await visibleNames('bo', serverId)).not.toContain('vault');
  });

  it('rolls the Membership change back when the hook throws', async () => {
    const { serverId } = await setup();
    const failing = { membershipEnded: () => Promise.reject(new Error('hook failed')) };

    await expect(
      removeMember(deps(failing), await ownerCaller('ada'), serverId, await world.userId('bo')),
    ).rejects.toThrow('hook failed');

    const [row] = await database.db
      .select()
      .from(membership)
      .where(eq(membership.userId, await world.userId('bo')));
    expect(row?.state).toBe('active');
    expect(await visibleNames('bo', serverId)).toContain('vault');
  });
});
