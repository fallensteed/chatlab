import { eq } from 'drizzle-orm';
import type { Queryable } from '../../../db/client';
import type { LoginAttempt, LoginAttemptRepo } from '../domain/ports';
import { loginAttempt } from './schema';

const attemptColumns = {
  bindingHash: loginAttempt.bindingHash,
  stateHash: loginAttempt.stateHash,
  nonce: loginAttempt.nonce,
  codeVerifier: loginAttempt.codeVerifier,
  returnPath: loginAttempt.returnPath,
  expiresAt: loginAttempt.expiresAt,
};

/** Login attempts stored in `login_attempt`; taking one deletes it, so it is single use. */
export function createLoginAttemptRepo(db: Queryable): LoginAttemptRepo {
  return {
    async create(attempt: LoginAttempt): Promise<void> {
      await db.insert(loginAttempt).values(attempt);
    },
    async take(stateHash: Buffer): Promise<LoginAttempt | null> {
      const [row] = await db
        .delete(loginAttempt)
        .where(eq(loginAttempt.stateHash, stateHash))
        .returning(attemptColumns);
      return row ?? null;
    },
  };
}
