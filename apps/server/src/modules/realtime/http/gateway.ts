import websocket from '@fastify/websocket';
import type { FastifyInstance } from 'fastify';
import { callerOf } from '../../../http/use-case-routes';
import type { SessionHook, SessionOf } from '../../servers';
import type { Stamp } from '../adapters/event-frames';
import type { FanOut } from '../adapters/fan-out';
import { serveSocket } from './socket-session';
import { createUpgradeAdmission, type AdmissionLimits } from './upgrade-admission';

const MAX_FRAME_BYTES = 16 * 1024;
const UPGRADE_PATH = '/api/ws';

export interface GatewayLimits extends AdmissionLimits {
  framesPerMinute: number;
}

export interface GatewayDependencies {
  fanOut: FanOut;
  requireSession: SessionHook;
  sessionOf: SessionOf;
  /** The one allowed `Origin` of an upgrade request. */
  publicOrigin: string;
  limits: GatewayLimits;
  now: () => Date;
  stamp: (at?: Date) => Stamp;
  newConnectionId: () => string;
  isSessionUsable: (sessionId: string) => Promise<boolean>;
}

/** Registers `realtime.connect` (GET /api/ws) of docs/events.md. */
export function registerGateway(app: FastifyInstance, deps: GatewayDependencies): void {
  const admission = createUpgradeAdmission({ ...deps });
  void app.register(async (scope) => {
    await scope.register(websocket, { options: { maxPayload: MAX_FRAME_BYTES } });
    scope.get(
      UPGRADE_PATH,
      {
        websocket: true,
        config: { action: 'realtime.connect' },
        preHandler: [admission.requireOrigin, deps.requireSession, admission.admit],
      },
      (socket, request) => {
        const caller = callerOf(request, deps.sessionOf);
        const closed = admission.releaseSlot(caller);
        socket.on('close', closed);
        serveSocket(socket, caller, request.id, request.log, {
          ...deps,
          framesPerMinute: deps.limits.framesPerMinute,
          connectionId: deps.newConnectionId(),
          sessionId: deps.sessionOf(request).id,
        });
      },
    );
  });
}
