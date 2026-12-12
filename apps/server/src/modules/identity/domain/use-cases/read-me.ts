import type { MeReadResponse } from '@chatlab/contracts';
import type { UserRecord } from '../ports';

export type ReadMeResult =
  { ok: true; me: MeReadResponse } | { ok: false; reason: 'user_disabled' };

/** The signed-in user's own profile; a disabled user gets no profile. */
export function readMe(user: UserRecord): ReadMeResult {
  if (user.status === 'disabled') return { ok: false, reason: 'user_disabled' };
  return {
    ok: true,
    me: { id: user.id, displayName: user.displayName, isAppAdmin: user.isAppAdmin },
  };
}
