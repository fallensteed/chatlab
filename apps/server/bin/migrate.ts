import { runMigrateCommand } from '../src/db/migrate-command';

const exitCode = await runMigrateCommand(process.env, (line) => process.stderr.write(`${line}\n`));
process.exit(exitCode);
