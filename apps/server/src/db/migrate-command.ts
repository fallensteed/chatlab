import { applyMigrations } from './migrate';

/** One line naming why a run failed; never the connection string, which holds a password. */
function failureReason(error: unknown): string {
  return String(error).replace(/\n[\s\S]*/, '');
}

/**
 * The migrate job's body: applies pending migrations with the owner URL from `env` and
 * returns the process exit code. Failures go to `writeError` as a single line.
 */
export async function runMigrateCommand(
  env: Record<string, string | undefined>,
  writeError: (line: string) => void,
): Promise<number> {
  const url = env['DATABASE_MIGRATION_URL'];
  if (url === undefined || url === '') {
    writeError('DATABASE_MIGRATION_URL is required');
    return 1;
  }
  try {
    await applyMigrations(url);
    return 0;
  } catch (error) {
    writeError(`migration failed: ${failureReason(error)}`);
    return 1;
  }
}
