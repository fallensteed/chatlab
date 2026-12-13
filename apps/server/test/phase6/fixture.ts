import { messagingWorld, type MessagingWorld, type Reply } from '../support/messaging-world';
import type { useTestDatabase } from '../support/db';

export const ROLES = ['owner', 'admin', 'moderator', 'member'] as const;
export type Role = (typeof ROLES)[number];

export interface Person {
  name: string;
  token: string;
  id: string;
}

export interface Fixture {
  world: MessagingWorld;
  /** A server with one person per role (names `<role>-<label>`), a public and a private channel. */
  serverWithRoles(label: string): Promise<ServerFixture>;
  /** A signed-in user with no membership anywhere. */
  stranger(name: string): Promise<Person>;
}

export interface ServerFixture {
  serverId: string;
  people: Record<Role, Person>;
  inviteId: string;
  inviteCode: string;
  publicChannelId: string;
  privateChannelId: string;
}

export const idOf = (reply: Reply): string => String(reply.body?.['id']);

async function addRoleMembers(
  world: MessagingWorld,
  person: (name: string) => Promise<Person>,
  serverId: string,
  label: string,
  inviteCode: string,
  owner: Person,
): Promise<Record<Role, Person>> {
  const people = { owner } as Record<Role, Person>;
  for (const role of ['admin', 'moderator', 'member'] as const) {
    const who = await person(`${role}-${label}`);
    await world.call(who.token, 'POST', '/api/invites/accept', { code: inviteCode });
    await world.setRole(serverId, who.name, role);
    people[role] = who;
  }
  return people;
}

/** Builds the full app over the test database; call `world.stop()` when the test ends. */
export async function buildFixture(database: ReturnType<typeof useTestDatabase>): Promise<Fixture> {
  const world = await messagingWorld(database);
  const person = async (name: string): Promise<Person> => {
    const token = await world.signIn(name);
    return { name, token, id: await world.userId(name) };
  };
  return {
    world,
    stranger: person,
    async serverWithRoles(label) {
      const owner = await person(`owner-${label}`);
      const serverId = idOf(
        await world.call(owner.token, 'POST', '/api/servers', {
          name: label,
          visibility: 'invite_only',
        }),
      );
      const invite = await world.call(owner.token, 'POST', `/api/servers/${serverId}/invites`, {});
      const inviteCode = String(invite.body?.['code']);
      const people = await addRoleMembers(world, person, serverId, label, inviteCode, owner);
      const channels = `/api/servers/${serverId}/channels`;
      const open = await world.call(owner.token, 'POST', channels, { name: 'open' });
      const secret = await world.call(owner.token, 'POST', channels, {
        name: 'secret',
        visibility: 'private',
      });
      return {
        serverId,
        people,
        inviteId: idOf(invite),
        inviteCode,
        publicChannelId: idOf(open),
        privateChannelId: idOf(secret),
      };
    },
  };
}
