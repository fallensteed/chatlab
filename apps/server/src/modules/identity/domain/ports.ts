import type { AuditEntryInput } from '../../audit';
import type { Notification } from '../../realtime';
import type { SessionTimeouts, SessionTimes, SessionTouch } from './session-timing';
import type { CallbackFailureReason } from './callback-guard';

/** What the sign-in attempt stored before redirecting; the callback must match it. */
export interface ExpectedCallback {
  state: string;
  nonce: string;
  codeVerifier: string;
}

export type ExchangeFailureReason = Extract<
  CallbackFailureReason,
  'token_invalid' | 'issuer_error'
>;

export type ExchangeResult =
  | { ok: true; subject: string; issuer: string; claims: Record<string, unknown> }
  | { ok: false; reason: ExchangeFailureReason };

/** The identity provider as the sign-in flow sees it. */
export interface OidcClient {
  /** Rejects with ApiError UNAVAILABLE when the issuer cannot be reached. */
  authorizationUrl(state: string, nonce: string, codeChallenge: string): Promise<URL>;
  /** Verifies the callback and ID token; reports failures instead of throwing. */
  exchange(
    callbackQuery: Record<string, string | undefined>,
    expected: ExpectedCallback,
  ): Promise<ExchangeResult>;
}

export type UserStatus = 'active' | 'disabled';

export interface UserRecord {
  id: string;
  displayName: string;
  isAppAdmin: boolean;
  status: UserStatus;
}

export interface UserProfileWrite {
  issuer: string;
  subject: string;
  displayName: string;
  email: string | null;
  isAppAdmin: boolean;
}

export interface UserRepo {
  /** Inserts or refreshes the user keyed by (issuer, subject); keeps the id. */
  upsert(profile: UserProfileWrite, now: Date): Promise<UserRecord>;
}

export interface NewSession extends Pick<SessionTimes, 'idleExpiresAt' | 'absoluteExpiresAt'> {
  userId: string;
  tokenHash: Buffer;
  now: Date;
}

export interface StoredSession extends SessionTimes {
  id: string;
  user: UserRecord;
}

export interface SessionRepo {
  create(session: NewSession): Promise<void>;
  findByTokenHash(tokenHash: Buffer): Promise<StoredSession | null>;
  findById(id: string): Promise<StoredSession | null>;
  /** Ends an active session as 'expired' or 'revoked'; no-op when already ended. */
  end(id: string, state: 'expired' | 'revoked', now: Date): Promise<void>;
  touch(id: string, touch: SessionTouch): Promise<void>;
}

/** Where an audited request came from. */
export interface RequestOrigin {
  requestId: string;
  sourceAddress: string;
}

/** The repositories of one database transaction. */
export interface IdentityTransaction {
  users: UserRepo;
  sessions: SessionRepo;
  recordAudit(entry: AuditEntryInput): Promise<void>;
  /** Sends a bus reference that is delivered only if this transaction commits. */
  publish(notification: Notification): Promise<void>;
}

/** Runs the work in one transaction: commit on return, roll back on throw. */
export type RunInTransaction = <T>(work: (tx: IdentityTransaction) => Promise<T>) => Promise<T>;

/** Session token generation and hashing; injected so tests are deterministic. */
export interface SessionTokens {
  /** A fresh unguessable cookie value (256 bits). */
  generate(): string;
  /** The SHA-256 digest that is stored instead of the token. */
  hash(token: string): Buffer;
}

export interface SessionPolicy {
  timeouts: SessionTimeouts;
  now(): Date;
}

/** A pending sign-in, as stored between the redirect to the issuer and the callback. */
export interface LoginAttempt {
  bindingHash: Buffer;
  stateHash: Buffer;
  nonce: string;
  codeVerifier: string;
  returnPath: string;
  expiresAt: Date;
}

export interface LoginAttemptRepo {
  create(attempt: LoginAttempt): Promise<void>;
  /** Deletes the attempt with this state hash and returns it; null when none exists. */
  take(stateHash: Buffer): Promise<LoginAttempt | null>;
}

/** The bulk deletes and updates of the session-cleanup job. */
export interface SessionCleanupRepo {
  /** Ends active sessions whose idle or absolute expiry has passed as 'expired'. */
  expireTimedOut(now: Date): Promise<void>;
  deleteEndedBefore(cutoff: Date): Promise<void>;
  deleteLoginAttemptsExpiredBefore(now: Date): Promise<void>;
}
