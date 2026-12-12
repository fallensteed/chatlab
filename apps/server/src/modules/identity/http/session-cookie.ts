import type { FastifyReply, FastifyRequest } from 'fastify';

export const SESSION_COOKIE_NAME = 'chatlab_session';
const MS_PER_SECOND = 1000;

/** The session cookie value sent with the request, if any. */
export function readSessionCookie(request: FastifyRequest): string | undefined {
  const header = request.headers.cookie;
  if (header === undefined) return undefined;
  for (const pair of header.split(';')) {
    const separator = pair.indexOf('=');
    if (pair.slice(0, separator).trim() === SESSION_COOKIE_NAME) {
      return pair.slice(separator + 1).trim();
    }
  }
  return undefined;
}

function cookieHeader(value: string, maxAgeSeconds: number): string {
  return `${SESSION_COOKIE_NAME}=${value}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=${String(maxAgeSeconds)}`;
}

/** Sets the session cookie; it never outlives the absolute timeout. */
export function setSessionCookie(reply: FastifyReply, token: string, absoluteMs: number): void {
  void reply.header('set-cookie', cookieHeader(token, Math.floor(absoluteMs / MS_PER_SECOND)));
}

/** Tells the browser to drop the session cookie. */
export function clearSessionCookie(reply: FastifyReply): void {
  void reply.header('set-cookie', cookieHeader('', 0));
}
