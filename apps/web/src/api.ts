import {
  appServerListResponseSchema,
  appSettingsReadResponseSchema,
  appSettingsUpdateResponseSchema,
  appUserListResponseSchema,
  auditListResponseSchema,
  channelCreateResponseSchema,
  channelUpdateResponseSchema,
  channelListResponseSchema,
  errorResponseSchema,
  inviteAcceptResponseSchema,
  inviteCreateResponseSchema,
  inviteListResponseSchema,
  meReadResponseSchema,
  memberListBannedResponseSchema,
  memberListResponseSchema,
  memberUpdateRoleResponseSchema,
  messageEditResponseSchema,
  messageListResponseSchema,
  messageSendResponseSchema,
  readStateUpdateResponseSchema,
  serverCreateResponseSchema,
  serverDirectoryResponseSchema,
  serverJoinResponseSchema,
  serverListResponseSchema,
  serverUpdateResponseSchema,
  uploadCompleteResponseSchema,
  uploadCreateResponseSchema,
  uploadDownloadResponseSchema,
} from '@chatlab/contracts';
import type {
  AppServerListResponse,
  AppSettingsReadResponse,
  AppSettingsUpdateRequest,
  AppSettingsUpdateResponse,
  AppUserListResponse,
  AuditListResponse,
  ChannelCreateRequest,
  ChannelUpdateRequest,
  ChannelListResponse,
  ErrorCode,
  InviteAcceptResponse,
  InviteCreateRequest,
  InviteCreateResponse,
  InviteListResponse,
  MeReadResponse,
  MemberListBannedResponse,
  MemberListResponse,
  MemberRole,
  MessageListResponse,
  MessageSendRequest,
  ServerCreateRequest,
  ServerDirectoryResponse,
  ServerListResponse,
  ServerUpdateRequest,
  UploadCreateRequest,
} from '@chatlab/contracts';

export type MeResult =
  | { kind: 'signedIn'; me: MeReadResponse }
  | { kind: 'signedOut' }
  | { kind: 'disabled' }
  | { kind: 'unavailable'; requestId?: string | undefined };

const HTTP_UNAUTHORIZED = 401;

async function classifyFailure(response: Response): Promise<MeResult> {
  if (response.status === HTTP_UNAUTHORIZED) return { kind: 'signedOut' };
  const parsed = errorResponseSchema.safeParse(await response.json().catch(() => null));
  if (parsed.success && parsed.data.error.code === 'USER_DISABLED') return { kind: 'disabled' };
  return {
    kind: 'unavailable',
    requestId: parsed.success ? parsed.data.error.requestId : undefined,
  };
}

/** Asks the server who is signed in; never throws, a network failure is `unavailable`. */
export async function fetchMe(): Promise<MeResult> {
  try {
    const response = await fetch('/api/me');
    if (!response.ok) return await classifyFailure(response);
    return { kind: 'signedIn', me: meReadResponseSchema.parse(await response.json()) };
  } catch {
    return { kind: 'unavailable' };
  }
}

/** Ends the server session; true when the server confirmed. */
export async function signOut(): Promise<boolean> {
  try {
    return (await fetch('/api/auth/logout', { method: 'POST' })).ok;
  } catch {
    return false;
  }
}

export type ApiResult<Data> =
  { ok: true; data: Data } | { ok: false; code: ErrorCode; requestId?: string | undefined };

type Parser<Data> = Readonly<{ parse: (input: unknown) => Data }>;

const HTTP_NO_CONTENT = 204;
const noContent: Parser<undefined> = { parse: () => undefined };

async function failureOf(response: Response): Promise<ApiResult<never>> {
  const parsed = errorResponseSchema.safeParse(await response.json().catch(() => null));
  if (!parsed.success) return { ok: false, code: 'UNAVAILABLE' };
  return { ok: false, code: parsed.data.error.code, requestId: parsed.data.error.requestId };
}

/** Calls a JSON route and validates the answer; never throws, a network failure is `UNAVAILABLE`. */
async function callApi<Data>(
  method: string,
  path: string,
  parser: Parser<Data>,
  body?: unknown,
): Promise<ApiResult<Data>> {
  try {
    const response = await fetch(path, {
      method,
      ...(body === undefined
        ? {}
        : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
    });
    if (!response.ok) return await failureOf(response);
    const payload: unknown =
      response.status === HTTP_NO_CONTENT ? undefined : await response.json();
    return { ok: true, data: parser.parse(payload) };
  } catch {
    return { ok: false, code: 'UNAVAILABLE' };
  }
}

const serverPath = (serverId: string): string => `/api/servers/${encodeURIComponent(serverId)}`;
const cursorQuery = (cursor: string | null): string =>
  cursor === null ? '' : `?cursor=${encodeURIComponent(cursor)}`;

/** Every server the caller belongs to, following the page cursors to the end. */
export async function fetchServers(): Promise<ApiResult<ServerListResponse['items']>> {
  const items: ServerListResponse['items'] = [];
  let query = '';
  for (;;) {
    const page = await callApi('GET', `/api/servers${query}`, serverListResponseSchema);
    if (!page.ok) return page;
    items.push(...page.data.items);
    if (page.data.nextCursor === null) return { ok: true, data: items };
    query = `?cursor=${encodeURIComponent(page.data.nextCursor)}`;
  }
}

/** The first page of the public directory. */
export function fetchDirectory(): Promise<ApiResult<ServerDirectoryResponse>> {
  return callApi('GET', '/api/directory', serverDirectoryResponseSchema);
}

/** Creates a server; the caller becomes its owner. */
export function createServer(request: ServerCreateRequest) {
  return callApi('POST', '/api/servers', serverCreateResponseSchema, request);
}

/** Joins a public server from the directory. */
export function joinServer(serverId: string) {
  return callApi('POST', `${serverPath(serverId)}/join`, serverJoinResponseSchema);
}

/** Accepts an invite code. */
export function acceptInvite(code: string): Promise<ApiResult<InviteAcceptResponse>> {
  return callApi('POST', '/api/invites/accept', inviteAcceptResponseSchema, { code });
}

/** Creates an invite; the answer carries the only copy of the code. */
export function createInvite(
  serverId: string,
  request: Partial<InviteCreateRequest> = {},
): Promise<ApiResult<InviteCreateResponse>> {
  return callApi('POST', `${serverPath(serverId)}/invites`, inviteCreateResponseSchema, request);
}

/** One page of a server's invites; `cursor` continues an earlier page. */
export function fetchInvites(
  serverId: string,
  cursor: string | null,
): Promise<ApiResult<InviteListResponse>> {
  return callApi(
    'GET',
    `${serverPath(serverId)}/invites${cursorQuery(cursor)}`,
    inviteListResponseSchema,
  );
}

/** Revokes an invite so its code stops working. */
export function revokeInvite(serverId: string, inviteId: string): Promise<ApiResult<undefined>> {
  return callApi(
    'DELETE',
    `${serverPath(serverId)}/invites/${encodeURIComponent(inviteId)}`,
    noContent,
  );
}

/** One page of a server's activity log, newest first. */
export function fetchServerAudit(
  serverId: string,
  cursor: string | null,
): Promise<ApiResult<AuditListResponse>> {
  return callApi(
    'GET',
    `${serverPath(serverId)}/audit${cursorQuery(cursor)}`,
    auditListResponseSchema,
  );
}

/** Leaves a server; `LAST_OWNER` when the caller is its only owner. */
export function leaveServer(serverId: string): Promise<ApiResult<undefined>> {
  return callApi('DELETE', `${serverPath(serverId)}/members/me`, noContent);
}

/** Renames a server or changes its visibility. */
export function updateServer(serverId: string, request: ServerUpdateRequest) {
  return callApi('PATCH', serverPath(serverId), serverUpdateResponseSchema, request);
}

/** Deletes a server for everyone. */
export function deleteServer(serverId: string): Promise<ApiResult<undefined>> {
  return callApi('DELETE', serverPath(serverId), noContent);
}

const memberPath = (serverId: string, userId: string): string =>
  `${serverPath(serverId)}/members/${encodeURIComponent(userId)}`;
const banPath = (serverId: string, userId: string): string =>
  `${serverPath(serverId)}/bans/${encodeURIComponent(userId)}`;

/** One page of a server's members; `cursor` continues an earlier page. */
export function fetchMembers(
  serverId: string,
  cursor: string | null,
): Promise<ApiResult<MemberListResponse>> {
  return callApi(
    'GET',
    `${serverPath(serverId)}/members${cursorQuery(cursor)}`,
    memberListResponseSchema,
  );
}

/** One page of a server's banned people; `cursor` continues an earlier page. */
export function fetchBans(
  serverId: string,
  cursor: string | null,
): Promise<ApiResult<MemberListBannedResponse>> {
  return callApi(
    'GET',
    `${serverPath(serverId)}/bans${cursorQuery(cursor)}`,
    memberListBannedResponseSchema,
  );
}

/** Gives a member another role. */
export function changeMemberRole(serverId: string, userId: string, role: MemberRole) {
  return callApi('PATCH', memberPath(serverId, userId), memberUpdateRoleResponseSchema, { role });
}

/** Removes a member; they may join again. */
export function removeMember(serverId: string, userId: string): Promise<ApiResult<undefined>> {
  return callApi('DELETE', memberPath(serverId, userId), noContent);
}

/** Bans a member; an empty reason is left out. */
export function banMember(
  serverId: string,
  userId: string,
  reason: string,
): Promise<ApiResult<undefined>> {
  return callApi('PUT', banPath(serverId, userId), noContent, reason === '' ? {} : { reason });
}

/** Lifts a ban; the person may join again. */
export function unbanMember(serverId: string, userId: string): Promise<ApiResult<undefined>> {
  return callApi('DELETE', banPath(serverId, userId), noContent);
}

/** The channels the caller can see, in the server's order. */
export function fetchChannels(serverId: string): Promise<ApiResult<ChannelListResponse>> {
  return callApi('GET', `${serverPath(serverId)}/channels`, channelListResponseSchema);
}

/** Creates a channel in a server. */
export function createChannel(serverId: string, request: ChannelCreateRequest) {
  return callApi('POST', `${serverPath(serverId)}/channels`, channelCreateResponseSchema, request);
}

/** A server in the caller's list, with the caller's role in it. */
export type ServerSummary = ServerListResponse['items'][number];

const channelPath = (channelId: string): string => `/api/channels/${encodeURIComponent(channelId)}`;

/** Renames a channel or changes its topic. */
export function updateChannel(channelId: string, request: ChannelUpdateRequest) {
  return callApi('PATCH', channelPath(channelId), channelUpdateResponseSchema, request);
}

/** Deletes a channel with its messages and files. */
export function deleteChannel(channelId: string): Promise<ApiResult<undefined>> {
  return callApi('DELETE', channelPath(channelId), noContent);
}

/** One page of a channel's messages, newest first; `cursor` continues an earlier page. */
export function fetchMessages(
  channelId: string,
  cursor: string | null,
): Promise<ApiResult<MessageListResponse>> {
  return callApi(
    'GET',
    `${channelPath(channelId)}/messages${cursorQuery(cursor)}`,
    messageListResponseSchema,
  );
}

/** Sends a message; repeating a `clientKey` is safe. */
export function sendMessage(channelId: string, request: MessageSendRequest) {
  return callApi('POST', `${channelPath(channelId)}/messages`, messageSendResponseSchema, request);
}

/** Changes the text of one of the caller's messages. */
export function editMessage(messageId: string, body: string) {
  return callApi(
    'PATCH',
    `/api/messages/${encodeURIComponent(messageId)}`,
    messageEditResponseSchema,
    { body },
  );
}

/** Deletes a message (author, or moderator and up). */
export function deleteMessage(messageId: string): Promise<ApiResult<undefined>> {
  return callApi('DELETE', `/api/messages/${encodeURIComponent(messageId)}`, noContent);
}

/** Records how far the caller has read in a channel. */
export function updateReadState(channelId: string, lastReadSeq: number) {
  return callApi('PUT', `${channelPath(channelId)}/read-state`, readStateUpdateResponseSchema, {
    lastReadSeq,
  });
}

/** Asks for a signed upload slot in a channel. */
export function createUpload(channelId: string, request: UploadCreateRequest) {
  return callApi('POST', `${channelPath(channelId)}/uploads`, uploadCreateResponseSchema, request);
}

/** Tells the server the bytes are in the store; the answer is the attachment. */
export function completeUpload(uploadId: string) {
  return callApi(
    'POST',
    `/api/uploads/${encodeURIComponent(uploadId)}/complete`,
    uploadCompleteResponseSchema,
  );
}

/** Asks for a short-lived download link; call it at click time, never ahead. */
export function fetchDownloadLink(uploadId: string) {
  return callApi(
    'GET',
    `/api/uploads/${encodeURIComponent(uploadId)}/download`,
    uploadDownloadResponseSchema,
  );
}

const HTTP_OK_MIN = 200;
const HTTP_OK_MAX = 300;

/** PUTs a file to its signed URL, reporting 0..100 progress; true when the store accepted it. */
export function putFile(
  url: string,
  headers: Readonly<Record<string, string>>,
  file: File,
  onProgress: (percent: number) => void,
): Promise<boolean> {
  return new Promise((resolve) => {
    const request = new XMLHttpRequest();
    request.open('PUT', url);
    for (const [name, value] of Object.entries(headers)) request.setRequestHeader(name, value);
    request.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress(Math.round((event.loaded / event.total) * 100));
    };
    request.onload = () => {
      resolve(request.status >= HTTP_OK_MIN && request.status < HTTP_OK_MAX);
    };
    request.onerror = () => {
      resolve(false);
    };
    request.send(file);
  });
}

/** Fetches a file's bytes from a signed link without letting the browser cache them. */
export async function fetchBlob(url: string): Promise<Blob | null> {
  try {
    const response = await fetch(url, { cache: 'no-store' });
    return response.ok ? await response.blob() : null;
  } catch {
    return null;
  }
}

const adminUserPath = (userId: string): string => `/api/admin/users/${encodeURIComponent(userId)}`;
const adminServerPath = (serverId: string): string =>
  `/api/admin/servers/${encodeURIComponent(serverId)}`;

/** One page of every person on the app. */
export function fetchAppUsers(cursor: string | null): Promise<ApiResult<AppUserListResponse>> {
  return callApi('GET', `/api/admin/users${cursorQuery(cursor)}`, appUserListResponseSchema);
}

/** Signs a person out everywhere and blocks sign-in. */
export function disableUser(userId: string): Promise<ApiResult<undefined>> {
  return callApi('POST', `${adminUserPath(userId)}/disable`, noContent);
}

/** Lets a disabled person sign in again. */
export function enableUser(userId: string): Promise<ApiResult<undefined>> {
  return callApi('POST', `${adminUserPath(userId)}/enable`, noContent);
}

/** One page of every server on the app, with status and member count. */
export function fetchAppServers(cursor: string | null): Promise<ApiResult<AppServerListResponse>> {
  return callApi('GET', `/api/admin/servers${cursorQuery(cursor)}`, appServerListResponseSchema);
}

/** Stops a server from being used without deleting it. */
export function disableAppServer(serverId: string): Promise<ApiResult<undefined>> {
  return callApi('POST', `${adminServerPath(serverId)}/disable`, noContent);
}

/** Brings a disabled server back. */
export function enableAppServer(serverId: string): Promise<ApiResult<undefined>> {
  return callApi('POST', `${adminServerPath(serverId)}/enable`, noContent);
}

/** Deletes any server for everyone, as an app admin. */
export function deleteAppServer(serverId: string): Promise<ApiResult<undefined>> {
  return callApi('DELETE', adminServerPath(serverId), noContent);
}

/** The app-wide settings. */
export function fetchAppSettings(): Promise<ApiResult<AppSettingsReadResponse>> {
  return callApi('GET', '/api/admin/settings', appSettingsReadResponseSchema);
}

/** Saves the app-wide settings. */
export function updateAppSettings(
  request: AppSettingsUpdateRequest,
): Promise<ApiResult<AppSettingsUpdateResponse>> {
  return callApi('PATCH', '/api/admin/settings', appSettingsUpdateResponseSchema, request);
}

/** One page of the app-wide activity log, newest first. */
export function fetchAppAudit(cursor: string | null): Promise<ApiResult<AuditListResponse>> {
  return callApi('GET', `/api/admin/audit${cursorQuery(cursor)}`, auditListResponseSchema);
}
