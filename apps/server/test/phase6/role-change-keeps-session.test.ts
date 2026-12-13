import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { closeTestApps } from '../support/app';
import { useTestDatabase } from '../support/db';
import { buildFixture, type Fixture } from './fixture';
import { session } from '../../src/modules/identity/adapters/schema';

const SOCKET_WAIT_MS = 2000;
const SOCKET_POLL_MS = 20;

describe('role change and the member session (ADR-021 item 4)', () => {
  const database = useTestDatabase();
  let fixture: Fixture;

  beforeEach(async () => {
    fixture = await buildFixture(database);
  });
  afterEach(async () => {
    await fixture.world.stop();
    await closeTestApps();
  });

  it('keeps the session active and the socket open while telling the member their new role', async () => {
    const a = await fixture.serverWithRoles('alpha');
    const { owner, member } = a.people;
    const socket = await fixture.world.connect(member.token);
    let socketClosed = false;
    void socket.closed.then(() => {
      socketClosed = true;
    });

    const change = await fixture.world.call(
      owner.token,
      'PATCH',
      `/api/servers/${a.serverId}/members/${member.id}`,
      { role: 'moderator' },
    );
    const deadline = Date.now() + SOCKET_WAIT_MS;
    while (socket.ofType('memberRoleChanged').length === 0 && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, SOCKET_POLL_MS));
    }

    expect(change.status).toBe(200);
    const sessions = await database.db.select().from(session).where(eq(session.userId, member.id));
    expect(sessions.map((row) => row.state)).toEqual(['active']);
    expect(socketClosed).toBe(false);
    expect(socket.ofType('memberRoleChanged')).toMatchObject([
      { payload: { userId: member.id, role: 'moderator' } },
    ]);
    expect((await fixture.world.call(member.token, 'GET', '/api/me')).status).toBe(200);
    socket.close();
  });
});
