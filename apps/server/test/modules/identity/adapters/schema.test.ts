import { describe, expect, it } from 'vitest';
import { appUser, loginAttempt, session } from '../../../../src/modules/identity/adapters/schema';
import { useTestDatabase } from '../../../support/db';

const database = useTestDatabase();
const now = new Date('2026-12-12T10:00:00Z');
const later = new Date('2026-12-12T22:00:00Z');

function userRow(subject: string) {
  return {
    issuer: 'https://issuer.test',
    subject,
    displayName: 'Ada',
    createdAt: now,
    updatedAt: now,
  };
}

async function insertUser(subject = 'sub-1'): Promise<string> {
  const [row] = await database.db
    .insert(appUser)
    .values(userRow(subject))
    .returning({ id: appUser.id });
  if (!row) throw new Error('insert returned no row');
  return row.id;
}

function sessionRow(userId: string, tokenByte: number) {
  return {
    tokenHash: Buffer.alloc(32, tokenByte),
    userId,
    createdAt: now,
    lastSeenAt: now,
    idleExpiresAt: later,
    absoluteExpiresAt: later,
  };
}

function attemptRow(byte: number, stateByte: number) {
  return {
    bindingHash: Buffer.alloc(32, byte),
    stateHash: Buffer.alloc(32, stateByte),
    nonce: 'n',
    codeVerifier: 'v',
    returnPath: '/',
    expiresAt: later,
  };
}

/** Drizzle wraps driver errors; the PostgreSQL error code sits on `cause`. */
function postgresCode(error: unknown): string | undefined {
  const cause = (error as { cause?: { code?: string } }).cause;
  return cause?.code;
}

async function expectRejected(write: Promise<unknown>, code: string): Promise<void> {
  const error = await write.then(
    () => undefined,
    (thrown: unknown) => thrown,
  );
  expect(postgresCode(error)).toBe(code);
}

const UNIQUE_VIOLATION = '23505';
const CHECK_VIOLATION = '23514';

describe('app_user', () => {
  it('generates a UUIDv7 id and the documented defaults', async () => {
    const [row] = await database.db.insert(appUser).values(userRow('sub-1')).returning();
    expect(row?.id).toMatch(/^[0-9a-f-]{14}7/);
    expect(row?.isAppAdmin).toBe(false);
    expect(row?.status).toBe('active');
    expect(row?.email).toBeNull();
  });

  it('refuses a second user with the same issuer and subject', async () => {
    await insertUser('sub-1');
    await expectRejected(database.db.insert(appUser).values(userRow('sub-1')), UNIQUE_VIOLATION);
  });

  it('refuses an empty display name, one over 80 characters and an unknown status', async () => {
    await expectRejected(
      database.db.insert(appUser).values({ ...userRow('a'), displayName: '' }),
      CHECK_VIOLATION,
    );
    await expectRejected(
      database.db.insert(appUser).values({ ...userRow('b'), displayName: 'x'.repeat(81) }),
      CHECK_VIOLATION,
    );
    await expectRejected(
      database.db.insert(appUser).values({ ...userRow('c'), status: 'gone' }),
      CHECK_VIOLATION,
    );
  });
});

describe('session', () => {
  it('accepts an active session without ended_at and a revoked one with it', async () => {
    const userId = await insertUser();
    await database.db.insert(session).values(sessionRow(userId, 1));
    await database.db
      .insert(session)
      .values({ ...sessionRow(userId, 2), state: 'revoked', endedAt: later });
    const states = await database.db.select({ state: session.state }).from(session);
    expect(states.map((row) => row.state).sort((a, b) => a.localeCompare(b))).toEqual([
      'active',
      'revoked',
    ]);
  });

  it("rejects state 'active' with ended_at set", async () => {
    const userId = await insertUser();
    await expectRejected(
      database.db
        .insert(session)
        .values({ ...sessionRow(userId, 1), state: 'active', endedAt: later }),
      CHECK_VIOLATION,
    );
  });

  it("rejects state 'revoked' without ended_at", async () => {
    const userId = await insertUser();
    await expectRejected(
      database.db.insert(session).values({ ...sessionRow(userId, 1), state: 'revoked' }),
      CHECK_VIOLATION,
    );
  });

  it('rejects an unknown state and a duplicate token hash', async () => {
    const userId = await insertUser();
    await expectRejected(
      database.db
        .insert(session)
        .values({ ...sessionRow(userId, 1), state: 'paused', endedAt: later }),
      CHECK_VIOLATION,
    );
    await database.db.insert(session).values(sessionRow(userId, 1));
    await expectRejected(
      database.db.insert(session).values(sessionRow(userId, 1)),
      UNIQUE_VIOLATION,
    );
  });
});

describe('login_attempt', () => {
  it('rejects a duplicate state_hash', async () => {
    await database.db.insert(loginAttempt).values(attemptRow(1, 9));
    await expectRejected(
      database.db.insert(loginAttempt).values(attemptRow(2, 9)),
      UNIQUE_VIOLATION,
    );
  });

  it('rejects a duplicate binding_hash', async () => {
    await database.db.insert(loginAttempt).values(attemptRow(1, 8));
    await expectRejected(
      database.db.insert(loginAttempt).values(attemptRow(1, 9)),
      UNIQUE_VIOLATION,
    );
  });

  it('rejects a return path that is not relative or is longer than 512', async () => {
    await expectRejected(
      database.db.insert(loginAttempt).values({ ...attemptRow(1, 1), returnPath: 'https://evil' }),
      CHECK_VIOLATION,
    );
    await expectRejected(
      database.db
        .insert(loginAttempt)
        .values({ ...attemptRow(2, 2), returnPath: `/${'a'.repeat(512)}` }),
      CHECK_VIOLATION,
    );
  });
});
