import { z } from 'zod';
import type { AppAdminConfig } from './modules/identity/domain/app-admin';

const DEFAULT_PORT = 13000; // ADR-007
const DEFAULT_HOST = '127.0.0.1'; // loopback unless the deployment says otherwise (ADR-007)
const DEFAULT_AUTH_RATE_LIMIT_PER_MINUTE = 20;
const DEFAULT_INVITE_ACCEPT_RATE_LIMIT_PER_MINUTE = 10;
const DEFAULT_CHANNEL_WRITE_RATE_LIMIT_PER_MINUTE = 20;
const DEFAULT_MESSAGE_SEND_RATE_LIMIT_PER_MINUTE = 60; // ADR-019 item 7
const DEFAULT_REALTIME_MAX_REPLAY = 1000; // docs/events.md, Resume protocol
const DEFAULT_OPEN_SOCKETS_PER_USER = 10; // ADR-019 item 7
const DEFAULT_UPGRADES_PER_MINUTE = 30;
const DEFAULT_FRAMES_PER_MINUTE = 120;
const DEFAULT_MAX_SUBSCRIPTIONS = 1000;
const MAX_PORT = 65535;
const DEFAULT_UPLOAD_MAX_BYTES = 26_214_400; // ADR-020 item 5
const DEFAULT_UPLOAD_MAX_PENDING = 20; // ADR-020 item 5
const DEFAULT_UPLOAD_CREATE_RATE_LIMIT_PER_MINUTE = 30; // ADR-020 item 5
const DEFAULT_EVENT_RETENTION_HOURS = 72; // ADR-016, docs/events.md
const DEFAULT_S3_REGION = 'us-east-1';
const DEFAULT_INLINE_TYPES = 'image/png,image/jpeg,image/gif,image/webp';
const DEFAULT_ALLOWED_TYPES = `${DEFAULT_INLINE_TYPES},application/pdf,text/plain,application/zip`;
// ADR-020 item 4: types a browser may run or render as a document, never served inline.
const FORBIDDEN_INLINE_TYPES = [
  'text/html',
  'image/svg+xml',
  'application/xhtml+xml',
  'text/xml',
  'application/xml',
  'text/javascript',
  'application/javascript',
  'application/x-javascript',
  'application/ecmascript',
  'text/ecmascript',
];

function splitList(text: string): string[] {
  return text
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item !== '');
}

const booleanText = z.enum(['true', 'false']).transform((text) => text === 'true');
const positiveInteger = z.coerce.number().int().positive();
const portNumber = z.coerce.number().int().min(0).max(MAX_PORT); // 0 lets the OS pick a free port

const mediaTypeList = (defaults: string) =>
  z
    .string()
    .default(defaults)
    .transform((text) => splitList(text.toLowerCase()));

const environmentSchema = z.object({
  DATABASE_URL: z.string().min(1),
  DATABASE_MIGRATION_URL: z.string().min(1).optional(),
  OIDC_ISSUER: z.url(),
  OIDC_CLIENT_ID: z.string().min(1),
  OIDC_CLIENT_SECRET: z.string().min(1).optional(),
  PUBLIC_ORIGIN: z.url(),
  HOST: z.string().min(1).default(DEFAULT_HOST),
  PORT: portNumber.default(DEFAULT_PORT),
  WEB_ROOT: z.string().min(1).optional(),
  MIGRATE_ON_START: booleanText.default(true),
  TRUST_PROXY: booleanText.default(false),
  AUTH_RATE_LIMIT_PER_MINUTE: positiveInteger.default(DEFAULT_AUTH_RATE_LIMIT_PER_MINUTE),
  INVITE_ACCEPT_RATE_LIMIT_PER_MINUTE: positiveInteger.default(
    DEFAULT_INVITE_ACCEPT_RATE_LIMIT_PER_MINUTE,
  ),
  CHANNEL_WRITE_RATE_LIMIT_PER_MINUTE: positiveInteger.default(
    DEFAULT_CHANNEL_WRITE_RATE_LIMIT_PER_MINUTE,
  ),
  MESSAGE_SEND_RATE_LIMIT_PER_MINUTE: positiveInteger.default(
    DEFAULT_MESSAGE_SEND_RATE_LIMIT_PER_MINUTE,
  ),
  REALTIME_MAX_REPLAY: positiveInteger.default(DEFAULT_REALTIME_MAX_REPLAY),
  REALTIME_OPEN_SOCKETS_PER_USER: positiveInteger.default(DEFAULT_OPEN_SOCKETS_PER_USER),
  REALTIME_UPGRADES_PER_MINUTE: positiveInteger.default(DEFAULT_UPGRADES_PER_MINUTE),
  REALTIME_FRAMES_PER_MINUTE: positiveInteger.default(DEFAULT_FRAMES_PER_MINUTE),
  REALTIME_MAX_SUBSCRIPTIONS: positiveInteger.default(DEFAULT_MAX_SUBSCRIPTIONS),
  UPLOAD_MAX_BYTES: positiveInteger.default(DEFAULT_UPLOAD_MAX_BYTES),
  UPLOAD_ALLOWED_TYPES: mediaTypeList(DEFAULT_ALLOWED_TYPES),
  UPLOAD_INLINE_TYPES: mediaTypeList(DEFAULT_INLINE_TYPES),
  UPLOAD_MAX_PENDING_PER_USER: positiveInteger.default(DEFAULT_UPLOAD_MAX_PENDING),
  UPLOAD_CREATE_RATE_LIMIT_PER_MINUTE: positiveInteger.default(
    DEFAULT_UPLOAD_CREATE_RATE_LIMIT_PER_MINUTE,
  ),
  EVENT_RETENTION_HOURS: positiveInteger.default(DEFAULT_EVENT_RETENTION_HOURS),
  S3_ENDPOINT: z.url().optional(),
  S3_PUBLIC_ENDPOINT: z.url().optional(),
  S3_REGION: z.string().min(1).default(DEFAULT_S3_REGION),
  S3_BUCKET: z.string().min(1).optional(),
  S3_ACCESS_KEY_ID: z.string().min(1).optional(),
  S3_SECRET_ACCESS_KEY: z.string().min(1).optional(),
  APP_ADMIN_SUBJECTS: z.string().default(''),
  APP_ADMIN_CLAIM: z.string().min(1).optional(),
  APP_ADMIN_CLAIM_VALUE: z.string().min(1).optional(),
  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
});

/** WebSocket gateway limits (ADR-019 item 7, docs/events.md). */
export interface RealtimeConfig {
  maxReplay: number;
  openSocketsPerUser: number;
  upgradesPerMinute: number;
  framesPerMinute: number;
  maxSubscriptions: number;
}

/** Upload limits and the inline allow list (ADR-020 items 4 and 5). */
export interface UploadConfig {
  maxBytes: number;
  allowedTypes: string[];
  inlineTypes: string[];
  maxPending: number;
  createRateLimitPerMinute: number;
}

/** The S3 connection. `publicEndpoint` is the origin browsers reach; it defaults to `endpoint`. */
export interface S3Config {
  endpoint: string;
  publicEndpoint: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
}

export interface Config {
  /** The least-privilege application role (docs/data-model.md#database-roles). */
  databaseUrl: string;
  /** The owner role; used only by migrations. Present whenever `migrateOnStart` is true. */
  databaseMigrationUrl: string | undefined;
  /** Whether start applies pending migrations; false when a separate job does (ADR-022). */
  migrateOnStart: boolean;
  oidcIssuer: string;
  oidcClientId: string;
  oidcClientSecret: string | undefined;
  /** Origin without a trailing slash, as browsers send it in `Origin`. */
  publicOrigin: string;
  host: string;
  port: number;
  /** Directory of built web assets; undefined serves the API only. */
  webRoot: string | undefined;
  trustProxy: boolean;
  authRateLimitPerMinute: number;
  inviteAcceptRateLimitPerMinute: number;
  channelWriteRateLimitPerMinute: number;
  messageSendRateLimitPerMinute: number;
  realtime: RealtimeConfig;
  uploads: UploadConfig;
  /** How long channel events stay replayable before the prune job removes them. */
  eventRetentionHours: number;
  /** Undefined until S3_ENDPOINT is set; the files routes need it. */
  s3: S3Config | undefined;
  /** Who is an app-wide admin: listed subjects, or a claim holding a value. */
  appAdmin: AppAdminConfig;
  logLevel: 'debug' | 'info' | 'warn' | 'error';
}

/** Raised at start-up; the message names variables, never their values. */
export class ConfigError extends Error {
  constructor(variables: string[]) {
    super(`Invalid or missing environment variables: ${variables.join(', ')}`);
    this.name = 'ConfigError';
  }
}

type Values = z.infer<typeof environmentSchema>;

function invalidUploadVariables(values: Values): string[] {
  const isInlineSafe = values.UPLOAD_INLINE_TYPES.every(
    (type) => values.UPLOAD_ALLOWED_TYPES.includes(type) && !FORBIDDEN_INLINE_TYPES.includes(type),
  );
  return isInlineSafe ? [] : ['UPLOAD_INLINE_TYPES'];
}

function missingMigrationVariables(values: Values): string[] {
  const isMissing = values.MIGRATE_ON_START && values.DATABASE_MIGRATION_URL === undefined;
  return isMissing ? ['DATABASE_MIGRATION_URL'] : [];
}

function missingS3Variables(values: Values): string[] {
  if (values.S3_ENDPOINT === undefined) return [];
  const required = {
    S3_BUCKET: values.S3_BUCKET,
    S3_ACCESS_KEY_ID: values.S3_ACCESS_KEY_ID,
    S3_SECRET_ACCESS_KEY: values.S3_SECRET_ACCESS_KEY,
  };
  return Object.entries(required)
    .filter(([, value]) => value === undefined)
    .map(([name]) => name);
}

function invalidVariables(values: Values): string[] {
  return [
    ...missingMigrationVariables(values),
    ...invalidUploadVariables(values),
    ...missingS3Variables(values),
  ];
}

function s3ConfigFrom(values: Values): S3Config | undefined {
  const { S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY } = values;
  if (S3_ENDPOINT === undefined || S3_BUCKET === undefined) return undefined;
  if (S3_ACCESS_KEY_ID === undefined || S3_SECRET_ACCESS_KEY === undefined) return undefined;
  return {
    endpoint: S3_ENDPOINT,
    publicEndpoint: values.S3_PUBLIC_ENDPOINT ?? S3_ENDPOINT,
    region: values.S3_REGION,
    bucket: S3_BUCKET,
    accessKeyId: S3_ACCESS_KEY_ID,
    secretAccessKey: S3_SECRET_ACCESS_KEY,
  };
}

function realtimeConfigFrom(values: Values): RealtimeConfig {
  return {
    maxReplay: values.REALTIME_MAX_REPLAY,
    openSocketsPerUser: values.REALTIME_OPEN_SOCKETS_PER_USER,
    upgradesPerMinute: values.REALTIME_UPGRADES_PER_MINUTE,
    framesPerMinute: values.REALTIME_FRAMES_PER_MINUTE,
    maxSubscriptions: values.REALTIME_MAX_SUBSCRIPTIONS,
  };
}

function uploadConfigFrom(values: Values): UploadConfig {
  return {
    maxBytes: values.UPLOAD_MAX_BYTES,
    allowedTypes: values.UPLOAD_ALLOWED_TYPES,
    inlineTypes: values.UPLOAD_INLINE_TYPES,
    maxPending: values.UPLOAD_MAX_PENDING_PER_USER,
    createRateLimitPerMinute: values.UPLOAD_CREATE_RATE_LIMIT_PER_MINUTE,
  };
}

/** Parses the environment once; throws ConfigError naming each bad variable. */
export function loadConfig(env: Record<string, string | undefined>): Config {
  const parsed = environmentSchema.safeParse(env);
  if (!parsed.success) {
    const names = parsed.error.issues.map((issue) => String(issue.path[0]));
    throw new ConfigError([...new Set(names)]);
  }
  const values = parsed.data;
  const invalid = invalidVariables(values);
  if (invalid.length > 0) throw new ConfigError(invalid);
  return {
    databaseUrl: values.DATABASE_URL,
    databaseMigrationUrl: values.DATABASE_MIGRATION_URL,
    migrateOnStart: values.MIGRATE_ON_START,
    oidcIssuer: values.OIDC_ISSUER,
    oidcClientId: values.OIDC_CLIENT_ID,
    oidcClientSecret: values.OIDC_CLIENT_SECRET,
    publicOrigin: new URL(values.PUBLIC_ORIGIN).origin,
    host: values.HOST,
    port: values.PORT,
    webRoot: values.WEB_ROOT,
    trustProxy: values.TRUST_PROXY,
    authRateLimitPerMinute: values.AUTH_RATE_LIMIT_PER_MINUTE,
    inviteAcceptRateLimitPerMinute: values.INVITE_ACCEPT_RATE_LIMIT_PER_MINUTE,
    channelWriteRateLimitPerMinute: values.CHANNEL_WRITE_RATE_LIMIT_PER_MINUTE,
    messageSendRateLimitPerMinute: values.MESSAGE_SEND_RATE_LIMIT_PER_MINUTE,
    realtime: realtimeConfigFrom(values),
    uploads: uploadConfigFrom(values),
    eventRetentionHours: values.EVENT_RETENTION_HOURS,
    s3: s3ConfigFrom(values),
    appAdmin: {
      subjects: splitList(values.APP_ADMIN_SUBJECTS),
      ...(values.APP_ADMIN_CLAIM !== undefined && { claim: values.APP_ADMIN_CLAIM }),
      ...(values.APP_ADMIN_CLAIM_VALUE !== undefined && { value: values.APP_ADMIN_CLAIM_VALUE }),
    },
    logLevel: values.LOG_LEVEL,
  };
}
