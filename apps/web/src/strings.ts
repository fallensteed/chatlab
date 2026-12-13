import type { ErrorCode } from '@chatlab/contracts';

/** User-visible text of the shell and shared components, in one place for translation. */
export const strings = {
  productName: 'Chatlab',
  loading: 'Loading',
  signOut: 'Sign out',
  retry: 'Retry',
  serversNav: 'Servers',
  channelsNav: 'Channels',
  requestIdLabel: 'Request id',
  signOutFailed: 'Sign-out did not complete. Try again.',
  noChannelSelected: 'Select a channel to start.',
  cancel: 'Cancel',
  close: 'Close',
  privateChannel: 'Private channel',
  noPermissionTitle: 'No permission',
  loadMore: 'Load more',
  loadMoreFailed: 'Could not load more. Try again.',
} as const;

/** Text of the shared activity table. */
export const auditStrings = {
  atColumn: 'When',
  actorColumn: 'Who',
  actionColumn: 'Action',
  targetColumn: 'Target',
  you: 'You',
  system: 'System',
} as const;

const errorMessages: Record<ErrorCode, string> = {
  VALIDATION_FAILED: 'Check the fields and try again.',
  UNAUTHENTICATED: 'Your session ended. Sign in again.',
  FORBIDDEN: 'You cannot do that.',
  ORIGIN_REJECTED: 'This request was refused. Reload the page.',
  USER_DISABLED: 'Your account is disabled. Ask an app admin',
  SERVER_DISABLED: 'An app admin has disabled this server',
  BANNED: 'You cannot join this server',
  NOT_FOUND: 'That does not exist, or you cannot see it.',
  CONFLICT: 'That name is taken.',
  LAST_OWNER: 'Choose another owner first',
  IDEMPOTENCY_CONFLICT: 'That was already sent.',
  UPLOAD_REJECTED: 'The upload was rejected.',
  UPLOAD_NOT_READY: 'The upload is not ready yet.',
  INVITE_INVALID: 'This invite has expired or was revoked. Ask for a new one',
  PAYLOAD_TOO_LARGE: 'That is too large.',
  UNSUPPORTED_MEDIA_TYPE: 'That type is not allowed.',
  RATE_LIMITED: 'Too many tries. Wait a moment and try again.',
  INTERNAL: 'Something went wrong. Try again.',
  UNAVAILABLE: 'Chatlab is unavailable right now. Try again.',
};

/** The one table that turns an error code into plain words. */
export function messageFor(code: ErrorCode): string {
  return errorMessages[code];
}
