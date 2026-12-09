import type { Principal } from '@roadside/auth';
import { Simulator, type RunConfig, type SimulatorStatus } from '@roadside/simulator';

import type { AppContext } from '../../context.js';
import { AppError } from '../../errors.js';
import { recordAudit, type RequestMeta } from '../audit/audit.js';

let instance: Simulator | null = null;

/** The in-process simulator, created on first use. Throws if this environment forbids it. */
function simulator(ctx: AppContext): Simulator {
  if (instance) return instance;
  if (ctx.env.APP_ENV === 'production' || !ctx.env.SIMULATOR_ENABLED) {
    throw new AppError('FORBIDDEN', 'The simulator is disabled in this environment');
  }
  instance = new Simulator({
    appEnv: ctx.env.APP_ENV,
    enabled: ctx.env.SIMULATOR_ENABLED,
    // Bots call this same server over loopback, through the normal API and its checks.
    baseUrl: `http://127.0.0.1:${ctx.env.PORT}`,
    mechanicOrigin: new URL(ctx.env.MECHANIC_APP_URL).origin,
    customerOrigin: new URL(ctx.env.CUSTOMER_APP_URL).origin,
    extraHeaders: ctx.env.ORIGIN_AUTH_SECRET ? { 'x-origin-auth': ctx.env.ORIGIN_AUTH_SECRET } : {},
    db: ctx.db.db,
    routing: ctx.routing,
    logger: ctx.logger,
  });
  return instance;
}

export async function startSimulator(
  ctx: AppContext,
  admin: Principal,
  config: RunConfig,
  meta: RequestMeta,
): Promise<SimulatorStatus> {
  const status = await simulator(ctx).start(config);
  await recordAudit(
    ctx.db.db,
    admin,
    { action: 'simulator.started', entityType: 'simulator', after: config },
    meta,
  );
  return status;
}

export async function stopSimulator(
  ctx: AppContext,
  admin: Principal,
  meta: RequestMeta,
): Promise<SimulatorStatus> {
  const status = instance ? await instance.stop() : idle;
  await recordAudit(
    ctx.db.db,
    admin,
    { action: 'simulator.stopped', entityType: 'simulator' },
    meta,
  );
  return status;
}

const idle: SimulatorStatus = {
  running: false,
  startedAt: null,
  stopsAt: null,
  requestsCreated: 0,
  bots: [],
};

export function simulatorStatus(ctx: AppContext): SimulatorStatus & { available: boolean } {
  return {
    ...(instance?.status() ?? idle),
    available: ctx.env.APP_ENV !== 'production' && ctx.env.SIMULATOR_ENABLED,
  };
}

/** Called on shutdown so bots go offline cleanly. */
export async function shutdownSimulator(): Promise<void> {
  if (instance?.running) await instance.stop();
}
