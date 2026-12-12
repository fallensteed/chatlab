import { errorResponseSchema, meReadResponseSchema } from '@chatlab/contracts';
import type { MeReadResponse } from '@chatlab/contracts';

export type MeResult =
  | { kind: 'signedIn'; me: MeReadResponse }
  | { kind: 'signedOut' }
  | { kind: 'disabled' }
  | { kind: 'unavailable'; requestId?: string | undefined };

const HTTP_UNAUTHORIZED = 401;

async function classifyFailure(response: Response): Promise<MeResult> {
  if (response.status === HTTP_UNAUTHORIZED) return { kind: 'signedOut' };
  const parsed = errorResponseSchema.safeParse(await response.json().catch(() => null));
  if (parsed.success && parsed.data.error.code === 'USER_DISABLED') return { kind: 'disabled' };
  return {
    kind: 'unavailable',
    requestId: parsed.success ? parsed.data.error.requestId : undefined,
  };
}

/** Asks the server who is signed in; never throws, a network failure is `unavailable`. */
export async function fetchMe(): Promise<MeResult> {
  try {
    const response = await fetch('/api/me');
    if (!response.ok) return await classifyFailure(response);
    return { kind: 'signedIn', me: meReadResponseSchema.parse(await response.json()) };
  } catch {
    return { kind: 'unavailable' };
  }
}

/** Ends the server session; true when the server confirmed. */
export async function signOut(): Promise<boolean> {
  try {
    return (await fetch('/api/auth/logout', { method: 'POST' })).ok;
  } catch {
    return false;
  }
}
