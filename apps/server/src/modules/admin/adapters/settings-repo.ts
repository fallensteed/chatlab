import { eq } from 'drizzle-orm';
import { serverCreationPolicySchema } from '@chatlab/contracts';
import type { Queryable } from '../../../db/client';
import type { SettingsRepo } from '../domain/ports';
import { appSetting } from './schema';

const SERVER_CREATION_KEY = 'server_creation';
const DEFAULT_SERVER_CREATION = 'everyone';

/** App settings stored in `app_setting`, one row per key. */
export function createSettingsRepo(tx: Queryable): SettingsRepo {
  return {
    async readServerCreation() {
      const [row] = await tx
        .select({ value: appSetting.value })
        .from(appSetting)
        .where(eq(appSetting.key, SERVER_CREATION_KEY));
      return serverCreationPolicySchema.parse(row?.value ?? DEFAULT_SERVER_CREATION);
    },
    async writeServerCreation(value, updatedBy, now) {
      const row = { value, updatedAt: now, updatedBy };
      await tx
        .insert(appSetting)
        .values({ key: SERVER_CREATION_KEY, ...row })
        .onConflictDoUpdate({ target: appSetting.key, set: row });
    },
  };
}
