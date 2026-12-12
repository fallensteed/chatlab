import type { FastifyReply, FastifyRequest } from 'fastify';
import { readCookie } from './session-cookie';

const BINDING_COOKIE_NAME = 'chatlab_login_binding';
const MS_PER_SECOND = 1000;

const cookieHeader = (value: string, maxAgeSeconds: number): string =>
  `${BINDING_COOKIE_NAME}=${value}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=${String(maxAgeSeconds)}`;

/** The binding cookie value sent with the request, if any. */
export function readBindingCookie(request: FastifyRequest): string | undefined {
  return readCookie(request, BINDING_COOKIE_NAME);
}

/** Ties the sign-in attempt to this browser; lives as long as the attempt. */
export function setBindingCookie(reply: FastifyReply, token: string, lifetimeMs: number): void {
  void reply.header('set-cookie', cookieHeader(token, Math.floor(lifetimeMs / MS_PER_SECOND)));
}

/** Drops the binding cookie once the attempt is used up. */
export function clearBindingCookie(reply: FastifyReply): void {
  void reply.header('set-cookie', cookieHeader('', 0));
}
