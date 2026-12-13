import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { extname, join, resolve, sep } from 'node:path';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { handleNotFound } from './errors';

const ASSETS_ROUTE = '/assets/*';
const ASSETS_DIRECTORY = 'assets';
const INDEX_FILE = 'index.html';
const API_PREFIX = '/api/';
const ONE_YEAR_SECONDS = 31_536_000;
const IMMUTABLE_CACHE = `public, max-age=${String(ONE_YEAR_SECONDS)}, immutable`;
const REVALIDATE_CACHE = 'no-cache';
const DEFAULT_CONTENT_TYPE = 'application/octet-stream';

const CONTENT_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

/** True when `target` is `directory` itself or lies below it. */
function isInside(directory: string, target: string): boolean {
  return target === directory || target.startsWith(directory + sep);
}

async function isFile(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isFile();
  } catch {
    return false; // a missing file or an unusable path (such as one with a NUL byte)
  }
}

function sendFile(reply: FastifyReply, path: string, cacheControl: string): FastifyReply {
  const contentType = CONTENT_TYPES[extname(path).toLowerCase()] ?? DEFAULT_CONTENT_TYPE;
  return reply
    .header('content-type', contentType)
    .header('cache-control', cacheControl)
    .send(createReadStream(path));
}

/** The URL path without its query, percent-decoded (Fastify has already refused malformed escapes). */
function decodedPath(request: FastifyRequest): string {
  return decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
}

function acceptsHtml(request: FastifyRequest): boolean {
  return String(request.headers.accept).includes('text/html');
}

function isWebPath(path: string): boolean {
  if (path.startsWith(API_PREFIX) || path === API_PREFIX.slice(0, -1)) return false;
  return !path.split('/').includes('..');
}

/**
 * Serves the fingerprinted files under `<webRoot>/assets` as immutable. Any other file
 * name is a 404, so the web root's own files are never listed by path.
 */
export function registerWebAssets(app: FastifyInstance, webRoot: string): void {
  const assetsRoot = resolve(webRoot, ASSETS_DIRECTORY);
  app.get(ASSETS_ROUTE, { config: { action: 'web.read' } }, async (request, reply) => {
    const { '*': name = '' } = request.params as { '*'?: string };
    const path = resolve(assetsRoot, name);
    if (!isInside(assetsRoot, path) || !(await isFile(path))) return handleNotFound(request, reply);
    return sendFile(reply, path, IMMUTABLE_CACHE);
  });
}

/**
 * The 404 handler when the web app is served: a browser navigation to an unknown path gets
 * `index.html` so the client-side router can take over; everything else is the API's JSON 404.
 */
export function webNotFoundHandler(webRoot: string) {
  const indexPath = join(resolve(webRoot), INDEX_FILE);
  return async (request: FastifyRequest, reply: FastifyReply): Promise<FastifyReply> => {
    const path = decodedPath(request);
    const isNavigation = request.method === 'GET' && acceptsHtml(request) && isWebPath(path);
    if (!isNavigation || !(await isFile(indexPath))) return handleNotFound(request, reply);
    return sendFile(reply, indexPath, REVALIDATE_CACHE);
  };
}
