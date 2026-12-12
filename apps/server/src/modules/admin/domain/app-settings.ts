import type { AppSettingsReadResponse, AppSettingsUpdateRequest } from '@chatlab/contracts';
import { requireAllowed, type Caller } from '../../servers';
import { appAuditOf } from './app-audit';
import type { AdminDependencies } from './ports';

/** Reads the app settings (`app.settings.read`). */
export function readSettings(
  deps: AdminDependencies,
  caller: Caller,
): Promise<AppSettingsReadResponse> {
  requireAllowed(caller, 'app.settings.read', {});
  return deps.inTransaction(async (tx) => ({
    serverCreation: await tx.settings.readServerCreation(),
  }));
}

/** Changes who may create servers and audits the old and new value (`app.settings.update`). */
export function updateSettings(
  deps: AdminDependencies,
  caller: Caller,
  request: AppSettingsUpdateRequest,
): Promise<AppSettingsReadResponse> {
  requireAllowed(caller, 'app.settings.update', {});
  const now = deps.now();
  return deps.inTransaction(async (tx) => {
    const before = await tx.settings.readServerCreation();
    await tx.settings.writeServerCreation(request.serverCreation, caller.userId, now);
    await tx.recordAudit(
      appAuditOf(caller, now, {
        action: 'app.settings.update',
        targetType: 'setting',
        before: { serverCreation: before },
        after: { serverCreation: request.serverCreation },
      }),
    );
    return { serverCreation: request.serverCreation };
  });
}
