import { describe, expect, it } from 'vitest';
import { auditEntry } from '../../../../src/modules/audit/adapters/schema';
import { appUser } from '../../../../src/modules/identity';
import { useTestDatabase } from '../../../support/db';

const database = useTestDatabase();
const at = new Date('2026-12-12T10:00:00Z');

function entry(action: string) {
  return { at, action, targetType: 'session', requestId: 'req-1' };
}

async function rejectionCode(write: Promise<unknown>): Promise<string | undefined> {
  const error = await write.then(
    () => undefined,
    (thrown: unknown) => thrown,
  );
  return (error as { cause?: { code?: string } } | undefined)?.cause?.code;
}

describe('audit_entry', () => {
  it('accepts a NULL actor and a NULL server', async () => {
    const [row] = await database.db
      .insert(auditEntry)
      .values(entry('auth.signin.failed'))
      .returning();
    expect(row?.actorId).toBeNull();
    expect(row?.serverId).toBeNull();
    expect(row?.id).toMatch(/^[0-9a-f-]{14}7/);
  });

  it('stores the source address and the before and after fields of an auth entry', async () => {
    const [user] = await database.db
      .insert(appUser)
      .values({
        issuer: 'https://issuer.test',
        subject: 's',
        displayName: 'Ada',
        createdAt: at,
        updatedAt: at,
      })
      .returning({ id: appUser.id });
    const [row] = await database.db
      .insert(auditEntry)
      .values({
        ...entry('auth.signin.succeeded'),
        actorId: user?.id,
        sourceAddress: '127.0.0.1',
        after: { a: 1 },
      })
      .returning();
    expect(row?.sourceAddress).toBe('127.0.0.1');
    expect(row?.after).toEqual({ a: 1 });
  });

  it('refuses a source address on an entry that is not auth.*', async () => {
    expect(
      await rejectionCode(
        database.db
          .insert(auditEntry)
          .values({ ...entry('server.create'), sourceAddress: '127.0.0.1' }),
      ),
    ).toBe('23514');
  });

  it('refuses an actor that is not a user', async () => {
    const unknownUser = '01890000-0000-7000-8000-000000000000';
    expect(
      await rejectionCode(
        database.db.insert(auditEntry).values({ ...entry('auth.signout'), actorId: unknownUser }),
      ),
    ).toBe('23503');
  });
});
