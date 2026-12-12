import type { AuditListResponse, PageRequest } from '@chatlab/contracts';
import type { AuditQuery, AuditRow } from '../../audit';
import { toAuditView } from '../../audit';
import {
  decodeCursor,
  loadServerScope,
  present,
  requireAllowed,
  toPage,
  type Caller,
  type ScopeReader,
} from '../../servers';

const CURSOR_KEY_SIZE = 2;

/** What the audit use cases need from their surroundings. */
export interface AuditListDependencies {
  scope: ScopeReader;
  listEntries(query: AuditQuery): Promise<AuditRow[]>;
  /** A sub-select of the channel ids whose entries the user may read in that server. */
  visibleChannelIds(serverId: string, userId: string): NonNullable<AuditQuery['visibleChannelIds']>;
}

function pageQuery(page: PageRequest): Pick<AuditQuery, 'after' | 'limit'> {
  const key = decodeCursor(page.cursor, CURSOR_KEY_SIZE);
  const [at, id] = key ?? [];
  const after = at === undefined || id === undefined ? undefined : { at: new Date(at), id };
  return { ...(after && { after }), limit: page.limit + 1 };
}

async function pageOf(
  deps: AuditListDependencies,
  page: PageRequest,
  query: Omit<AuditQuery, 'after' | 'limit'>,
): Promise<AuditListResponse> {
  const rows = await deps.listEntries({ ...query, ...pageQuery(page) });
  return toPage(rows, page.limit, toAuditView, (row) => [row.at.toISOString(), row.id]);
}

/** Lists a server's entries; admins do not see those of private channels they are not in. */
export async function listServerAudit(
  deps: AuditListDependencies,
  caller: Caller,
  serverId: string,
  page: PageRequest,
): Promise<AuditListResponse> {
  const scope = await loadServerScope(deps.scope, serverId, caller.userId);
  requireAllowed(caller, 'audit.listServer', scope.facts);
  const isOwner = present(scope.membership).role === 'owner';
  return pageOf(deps, page, {
    serverId,
    ...(!isOwner && { visibleChannelIds: deps.visibleChannelIds(serverId, caller.userId) }),
  });
}

/** Lists every entry of the app (`app.audit.list`). */
export async function listAppAudit(
  deps: AuditListDependencies,
  caller: Caller,
  page: PageRequest,
): Promise<AuditListResponse> {
  requireAllowed(caller, 'app.audit.list', {});
  return pageOf(deps, page, {});
}
