import type { FastifyRequest } from 'fastify';
import { describe, expect, it } from 'vitest';
import { createUpgradeAdmission } from '../../../src/modules/realtime/http/upgrade-admission';
import type { SessionOf } from '../../../src/modules/servers';

const USER = { id: 'user-1', displayName: 'Ada', status: 'active', isAppAdmin: false };

function setup(openSocketsPerUser: number) {
  const sessionOf = (() => ({ id: 'session-1', user: USER })) as unknown as SessionOf;
  const admission = createUpgradeAdmission({
    publicOrigin: 'https://chat.example',
    sessionOf,
    limits: { openSocketsPerUser, upgradesPerMinute: 1000 },
    now: () => new Date('2026-01-01T00:00:00Z'),
  });
  const request = { id: 'request-1', headers: {} } as unknown as FastifyRequest;
  return { admission, request };
}

describe('upgrade admission', () => {
  it('refuses concurrent upgrades beyond the open-socket cap before any socket has opened', async () => {
    const { admission, request } = setup(2);

    const outcomes = await Promise.allSettled([
      admission.admit(request),
      admission.admit(request),
      admission.admit(request),
    ]);

    expect(outcomes.map((outcome) => outcome.status)).toEqual([
      'fulfilled',
      'fulfilled',
      'rejected',
    ]);
  });

  it('frees the slot when the socket closes', async () => {
    const { admission, request } = setup(1);
    await admission.admit(request);
    const release = admission.releaseSlot({ userId: USER.id } as never);

    release();

    await expect(admission.admit(request)).resolves.toBeUndefined();
  });
});
