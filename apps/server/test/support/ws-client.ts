import { realtimeEventSchema, type RealtimeEvent } from '@chatlab/contracts';
import type { IncomingMessage } from 'node:http';
import { expect } from 'vitest';
import WebSocket from 'ws';
import { PUBLIC_ORIGIN } from './app';

export interface SocketOptions {
  origin?: string;
  /** Leave the cookie out of the upgrade request. */
  anonymous?: boolean;
  /** Do not answer the server's pings. */
  silent?: boolean;
}

export interface OpenedSocket {
  /** Every frame received so far, parsed by the contract schema. */
  frames: RealtimeEvent[];
  send(frame: object): void;
  raw: WebSocket;
  /** Resolves with the close code. */
  closed: Promise<number>;
  /** Frames of one type received so far. */
  ofType(type: RealtimeEvent['type']): RealtimeEvent[];
  close(): void;
}

/** An upgrade the server answered with an HTTP error instead of switching protocols. */
export class RefusedUpgrade extends Error {
  constructor(
    readonly status: number,
    readonly body: Record<string, unknown> | null,
  ) {
    super(`upgrade refused with ${String(status)}`);
  }
}

function headersOf(token: string, options: SocketOptions): Record<string, string> {
  return {
    origin: options.origin ?? PUBLIC_ORIGIN,
    ...(!options.anonymous && { cookie: `chatlab_session=${token}` }),
  };
}

/** Collects the refusal of an upgrade as a RefusedUpgrade. */
function readRefusal(response: IncomingMessage): Promise<RefusedUpgrade> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    response.on('data', (chunk: Buffer) => chunks.push(chunk));
    response.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8');
      const body = text ? (JSON.parse(text) as Record<string, unknown>) : null;
      resolve(new RefusedUpgrade(response.statusCode ?? 0, body));
    });
  });
}

function whenOpen(raw: WebSocket): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    raw.once('open', resolve);
    raw.once('error', reject);
    raw.once('unexpected-response', (_request, response) => {
      void readRefusal(response).then(reject);
    });
  });
}

/** Opens a socket and waits for its `ready` frame. A refused upgrade rejects with RefusedUpgrade. */
export async function openSocket(
  url: string,
  token: string,
  options: SocketOptions = {},
): Promise<OpenedSocket> {
  const raw = new WebSocket(url, { headers: headersOf(token, options), autoPong: !options.silent });
  const frames: RealtimeEvent[] = [];
  raw.on('message', (data: Buffer) => {
    frames.push(realtimeEventSchema.parse(JSON.parse(data.toString('utf8'))));
  });
  const closed = new Promise<number>((resolve) => raw.on('close', resolve));
  await whenOpen(raw);
  const opened: OpenedSocket = {
    frames,
    raw,
    closed,
    send: (frame) => {
      raw.send(JSON.stringify(frame));
    },
    ofType: (type) => frames.filter((frame) => frame.type === type),
    close: () => {
      raw.close();
    },
  };
  await expect.poll(() => opened.ofType('ready').length).toBe(1);
  return opened;
}

/** The refusal of an upgrade that must fail. */
export async function refusedUpgrade(attempt: Promise<OpenedSocket>): Promise<RefusedUpgrade> {
  try {
    (await attempt).close();
  } catch (refusal) {
    if (refusal instanceof RefusedUpgrade) return refusal;
    throw refusal;
  }
  throw new Error('the upgrade was accepted');
}
