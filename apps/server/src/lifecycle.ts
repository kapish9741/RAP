import type { Logger } from 'pino';

/**
 * Runs shutdown steps in order on SIGTERM/SIGINT. Cloud Run allows 10 s after SIGTERM,
 * so a hard exit fires at 9.5 s if a step hangs.
 */
export function installGracefulShutdown(logger: Logger, steps: Array<() => Promise<void>>): void {
  let shuttingDown = false;
  const shutdown = (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info({ signal }, 'shutting down');
    const hardExit = setTimeout(() => {
      logger.error('shutdown timed out; exiting');
      process.exit(1);
    }, 9_500);
    hardExit.unref();

    void (async () => {
      for (const step of steps) {
        try {
          await step();
        } catch (err) {
          logger.error({ err }, 'shutdown step failed');
        }
      }
      logger.info('shutdown complete');
      process.exit(0);
    })();
  };
  process.once('SIGTERM', () => shutdown('SIGTERM'));
  process.once('SIGINT', () => shutdown('SIGINT'));
}
