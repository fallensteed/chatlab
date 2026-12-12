import { customType, timestamp } from 'drizzle-orm/pg-core';

/** Raw bytes; used for SHA-256 hashes of secrets (session tokens, OIDC state). */
export const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType: () => 'bytea',
});

/** A UTC instant; times are supplied by the code, so these columns never carry a default. */
export const instant = (name: string) => timestamp(name, { withTimezone: true });
