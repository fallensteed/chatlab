import { vi } from 'vitest';

export const ME = {
  id: '0192f0f0-0000-7000-8000-000000000001',
  displayName: 'Alice Example',
  isAppAdmin: false,
};

export const json = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
export const failure = (status: number, code: string): Response =>
  json(status, { error: { code, message: 'x', requestId: 'req-1' } });
export const page = (items: unknown[], nextCursor: string | null = null): Response =>
  json(200, { items, nextCursor });

type Handler = () => Response | Error | Promise<Response>;
export type ApiCall = { key: string; body: unknown };

/** Stubs `fetch` with one handler per "METHOD /path"; unknown routes fail like a dead network. */
export function installApi(routes: Record<string, Handler>): { calls: ApiCall[] } {
  const calls: ApiCall[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn((path: string, init?: { method?: string; body?: string }) => {
      const key = `${init?.method ?? 'GET'} ${path}`;
      calls.push({ key, body: init?.body === undefined ? undefined : JSON.parse(init.body) });
      const isMessageList = /^GET \/api\/channels\/[^/]+\/messages/.test(key);
      const fallback = isMessageList ? page([]) : new Error(`no route ${key}`);
      const answer = routes[key]?.() ?? fallback;
      return answer instanceof Error ? Promise.reject(answer) : answer;
    }),
  );
  return { calls };
}

export const SA = '0192f0f0-0000-7000-8000-0000000000a1';
export const SB = '0192f0f0-0000-7000-8000-0000000000b1';
export const SNEW = '0192f0f0-0000-7000-8000-0000000000e1';
export const cid = (n: number): string => `0192f0f0-0000-7000-8000-00000000c00${String(n)}`;

export const SERVER_A = { id: SA, name: 'Design Team', visibility: 'invite_only', myRole: 'owner' };
export const SERVER_B = { id: SB, name: 'Book Club', visibility: 'public', myRole: 'member' };
export const channel = (id: string, name: string, extra: Record<string, unknown> = {}) => ({
  id,
  name,
  topic: '',
  visibility: 'public',
  lastSeq: 0,
  lastReadSeq: 0,
  unreadCount: 0,
  ...extra,
});
export const openAt = (path: string): void => {
  window.history.replaceState(null, '', path);
};

/** A promise settled by hand, to hold a request open while the test looks at the loading state. */
export function defer<Value>(): { promise: Promise<Value>; resolve: (value: Value) => void } {
  let resolve: (value: Value) => void = () => undefined;
  const promise = new Promise<Value>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

/** Replaces WebSocket with a socket that never connects, so screens that open one stay offline. */
export function stubIdleWebSocket(): void {
  vi.stubGlobal(
    'WebSocket',
    class {
      readyState = 0;
      onmessage = null;
      onclose = null;
      send(): void {}
      close(): void {}
    },
  );
}
