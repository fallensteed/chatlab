// Container HEALTHCHECK: exits 0 only when this server's /healthz answers 200.
export {}; // makes this file a module so top-level await is allowed
const DEFAULT_PORT = '13000';
const TIMEOUT_MS = 3000;

const port = process.env.PORT ?? DEFAULT_PORT;
try {
  const response = await fetch(`http://127.0.0.1:${port}/healthz`, {
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  process.exit(response.status === 200 ? 0 : 1);
} catch {
  process.exit(1);
}
