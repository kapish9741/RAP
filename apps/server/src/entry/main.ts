// Pilot entry point: API, realtime and worker in one process (ADR-0001).
import { buildApiApp } from '../api/app.js';
import { installGracefulShutdown } from '../lifecycle.js';
import { attachRealtime } from '../realtime/server.js';
import { startWorker } from '../worker/worker.js';
import { bootstrap } from './bootstrap.js';

const ctx = await bootstrap({ superviseJobs: true });
const app = await buildApiApp(ctx);
await app.ready();
const realtime = attachRealtime(app.server, ctx);
await startWorker(ctx);
await app.listen({ host: ctx.env.HOST, port: ctx.env.PORT });

installGracefulShutdown(ctx.logger, [
  async () => {
    ctx.draining = true;
  },
  () => realtime.close(),
  () => app.close(),
  () => ctx.close(),
]);
