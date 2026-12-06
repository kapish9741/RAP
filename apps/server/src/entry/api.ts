// API only. Jobs can be enqueued but are processed by the worker service.
import { buildApiApp } from '../api/app.js';
import { installGracefulShutdown } from '../lifecycle.js';
import { bootstrap } from './bootstrap.js';

const ctx = await bootstrap({ superviseJobs: false });
const app = await buildApiApp(ctx);
await app.listen({ host: ctx.env.HOST, port: ctx.env.PORT });

installGracefulShutdown(ctx.logger, [
  async () => {
    ctx.draining = true;
  },
  () => app.close(),
  () => ctx.close(),
]);
