import type { Queryable } from '../../../db/client';
import type { UserProfileWrite, UserRecord, UserRepo } from '../domain/ports';
import { appUser } from './schema';

const returnedColumns = {
  id: appUser.id,
  displayName: appUser.displayName,
  isAppAdmin: appUser.isAppAdmin,
  status: appUser.status,
};

/** Users stored in `app_user`. */
export function createUserRepo(tx: Queryable): UserRepo {
  return {
    async upsert(profile: UserProfileWrite, now: Date): Promise<UserRecord> {
      const refreshed = {
        displayName: profile.displayName,
        email: profile.email,
        isAppAdmin: profile.isAppAdmin,
        updatedAt: now,
      };
      const [row] = await tx
        .insert(appUser)
        .values({
          issuer: profile.issuer,
          subject: profile.subject,
          ...refreshed,
          createdAt: now,
        })
        .onConflictDoUpdate({ target: [appUser.issuer, appUser.subject], set: refreshed })
        .returning(returnedColumns);
      if (!row) throw new Error('app_user upsert returned no row');
      return { ...row, status: row.status === 'disabled' ? 'disabled' : 'active' };
    },
  };
}
