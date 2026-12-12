import { z } from 'zod';
import type { AppAdminConfig } from './modules/identity/domain/app-admin';

const DEFAULT_PORT = 13000; // ADR-007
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

const booleanText = z.enum(['true', 'false']).transform((text) => text === 'true');
const positiveInteger = z.coerce.number().int().positive();
const portNumber = z.coerce.number().int().min(0).max(MAX_PORT); // 0 lets the OS pick a free port

const environmentSchema = z.object({
  DATABASE_URL: z.string().min(1),
  OIDC_ISSUER: z.url(),
  OIDC_CLIENT_ID: z.string().min(1),
  OIDC_CLIENT_SECRET: z.string().min(1).optional(),
  PUBLIC_ORIGIN: z.url(),
  PORT: portNumber.default(DEFAULT_PORT),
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
  APP_ADMIN_SUBJECTS: z.string().default(''),
  APP_ADMIN_CLAIM: z.string().min(1).optional(),
  APP_ADMIN_CLAIM_VALUE: z.string().min(1).optional(),
  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
});

function splitList(text: string): string[] {
  return text
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item !== '');
}

/** WebSocket gateway limits (ADR-019 item 7, docs/events.md). */
export interface RealtimeConfig {
  maxReplay: number;
  openSocketsPerUser: number;
  upgradesPerMinute: number;
  framesPerMinute: number;
  maxSubscriptions: number;
}

export interface Config {
  databaseUrl: string;
  oidcIssuer: string;
  oidcClientId: string;
  oidcClientSecret: string | undefined;
  /** Origin without a trailing slash, as browsers send it in `Origin`. */
  publicOrigin: string;
  port: number;
  trustProxy: boolean;
  authRateLimitPerMinute: number;
  inviteAcceptRateLimitPerMinute: number;
  channelWriteRateLimitPerMinute: number;
  messageSendRateLimitPerMinute: number;
  realtime: RealtimeConfig;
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

/** Parses the environment once; throws ConfigError naming each bad variable. */
export function loadConfig(env: Record<string, string | undefined>): Config {
  const parsed = environmentSchema.safeParse(env);
  if (!parsed.success) {
    const names = parsed.error.issues.map((issue) => String(issue.path[0]));
    throw new ConfigError([...new Set(names)]);
  }
  const values = parsed.data;
  return {
    databaseUrl: values.DATABASE_URL,
    oidcIssuer: values.OIDC_ISSUER,
    oidcClientId: values.OIDC_CLIENT_ID,
    oidcClientSecret: values.OIDC_CLIENT_SECRET,
    publicOrigin: new URL(values.PUBLIC_ORIGIN).origin,
    port: values.PORT,
    trustProxy: values.TRUST_PROXY,
    authRateLimitPerMinute: values.AUTH_RATE_LIMIT_PER_MINUTE,
    inviteAcceptRateLimitPerMinute: values.INVITE_ACCEPT_RATE_LIMIT_PER_MINUTE,
    channelWriteRateLimitPerMinute: values.CHANNEL_WRITE_RATE_LIMIT_PER_MINUTE,
    messageSendRateLimitPerMinute: values.MESSAGE_SEND_RATE_LIMIT_PER_MINUTE,
    realtime: {
      maxReplay: values.REALTIME_MAX_REPLAY,
      openSocketsPerUser: values.REALTIME_OPEN_SOCKETS_PER_USER,
      upgradesPerMinute: values.REALTIME_UPGRADES_PER_MINUTE,
      framesPerMinute: values.REALTIME_FRAMES_PER_MINUTE,
      maxSubscriptions: values.REALTIME_MAX_SUBSCRIPTIONS,
    },
    appAdmin: {
      subjects: splitList(values.APP_ADMIN_SUBJECTS),
      ...(values.APP_ADMIN_CLAIM !== undefined && { claim: values.APP_ADMIN_CLAIM }),
      ...(values.APP_ADMIN_CLAIM_VALUE !== undefined && { value: values.APP_ADMIN_CLAIM_VALUE }),
    },
    logLevel: values.LOG_LEVEL,
  };
}
