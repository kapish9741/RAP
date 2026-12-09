/**
 * Hard guard (architecture §13): the simulator must be impossible to run in production, whatever
 * the other flags say. Every entry point calls this before touching anything.
 */
export class SimulatorForbiddenError extends Error {
  constructor(reason: string) {
    super(`Simulator refused to start: ${reason}`);
    this.name = 'SimulatorForbiddenError';
  }
}

export function assertSimulatorAllowed(env: {
  APP_ENV: string;
  SIMULATOR_ENABLED?: boolean | undefined;
}): void {
  if (env.APP_ENV === 'production') throw new SimulatorForbiddenError('APP_ENV is production');
  if (env.SIMULATOR_ENABLED === false)
    throw new SimulatorForbiddenError('SIMULATOR_ENABLED is false');
}
