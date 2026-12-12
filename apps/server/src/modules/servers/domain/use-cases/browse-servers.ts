import type {
  MemberListResponse,
  PageRequest,
  ServerDirectoryResponse,
  ServerListResponse,
} from '@chatlab/contracts';
import { decodeCursor, toPage } from '../paging';
import type { Caller, ServersDependencies } from '../ports';
import { loadServerScope, requireAllowed, toServerView } from '../scope';

const SERVER_KEY_SIZE = 2;
const MEMBER_KEY_SIZE = 1;
/** Repositories get one row more than the page so the use case can tell whether another follows. */
const lookahead = (limit: number): number => limit + 1;

function serverKeyAfter(cursor: string | undefined): { name: string; id: string } | undefined {
  const key = decodeCursor(cursor, SERVER_KEY_SIZE);
  const [name, id] = key ?? [];
  return name === undefined || id === undefined ? undefined : { name, id };
}

/** Lists the caller's active memberships by server name, then id (`server.list`). */
export function listServers(
  deps: ServersDependencies,
  caller: Caller,
  page: PageRequest,
): Promise<ServerListResponse> {
  requireAllowed(caller, 'server.list', {});
  const after = serverKeyAfter(page.cursor);
  return deps.inTransaction(async (tx) => {
    const rows = await tx.servers.listJoined(caller.userId, {
      after,
      limit: lookahead(page.limit),
    });
    return toPage(
      rows,
      page.limit,
      ({ server, role }) => ({ ...toServerView(server), myRole: role }),
      ({ server }) => [server.name, server.id],
    );
  });
}

/** Lists public, active servers by name, then id (`server.directory`). */
export function listDirectory(
  deps: ServersDependencies,
  caller: Caller,
  page: PageRequest,
): Promise<ServerDirectoryResponse> {
  requireAllowed(caller, 'server.directory', {});
  const after = serverKeyAfter(page.cursor);
  return deps.inTransaction(async (tx) => {
    const rows = await tx.servers.listPublic({ after, limit: lookahead(page.limit) });
    return toPage(rows, page.limit, toServerView, (server) => [server.name, server.id]);
  });
}

/** Lists the active members of a server by user id (`member.list`). */
export function listMembers(
  deps: ServersDependencies,
  caller: Caller,
  serverId: string,
  page: PageRequest,
): Promise<MemberListResponse> {
  const after = decodeCursor(page.cursor, MEMBER_KEY_SIZE)?.[0];
  return deps.inTransaction(async (tx) => {
    const scope = await loadServerScope(tx.servers, serverId, caller.userId);
    requireAllowed(caller, 'member.list', scope.facts);
    const rows = await tx.servers.listActiveMembers(serverId, {
      after,
      limit: lookahead(page.limit),
    });
    return toPage(
      rows,
      page.limit,
      (row) => row,
      (row) => [row.userId],
    );
  });
}
