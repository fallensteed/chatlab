// Bundles the server, the migrate job and the container healthcheck into dist/. Workspace packages (@chatlab/*) are
// inlined because they ship as TypeScript; every npm dependency stays external and is
// installed next to the bundle.
import { cp, readFile, rm } from 'node:fs/promises';
import { URL } from 'node:url';
import { build } from 'esbuild';

const manifest = JSON.parse(await readFile(new URL('./package.json', import.meta.url), 'utf8'));
const npmDependencies = Object.keys(manifest.dependencies).filter(
  (name) => !name.startsWith('@chatlab/'),
);

await rm(new URL('./dist', import.meta.url), { recursive: true, force: true });
await build({
  entryPoints: {
    serve: 'bin/serve.ts',
    migrate: 'bin/migrate.ts',
    healthcheck: 'bin/healthcheck.ts',
  },
  outdir: 'dist',
  outExtension: { '.js': '.mjs' },
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'esm',
  external: npmDependencies,
  logLevel: 'info',
});
// The migration runner reads the SQL files from beside the bundle.
await cp(new URL('./drizzle', import.meta.url), new URL('./dist/drizzle', import.meta.url), {
  recursive: true,
});
