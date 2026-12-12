import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import pg from 'pg';

/** The Drizzle handle adapters receive; a transaction handle has the same shape. */
export type Database = NodePgDatabase;

export interface DatabaseHandle {
  db: Database;
  /** The underlying pool, for health checks and test housekeeping only. */
  pool: pg.Pool;
  close(): Promise<void>;
}

export interface DatabaseOptions {
  maxConnections?: number;
}

const DEFAULT_MAX_CONNECTIONS = 10;

/** Opens a connection pool; connections are made lazily on first use. */
export function connectDatabase(url: string, options: DatabaseOptions = {}): DatabaseHandle {
  const pool = new pg.Pool({
    connectionString: url,
    max: options.maxConnections ?? DEFAULT_MAX_CONNECTIONS,
  });
  return { db: drizzle({ client: pool }), pool, close: () => pool.end() };
}
