// Background jobs only. Cloud Run still needs a port, so a tiny liveness endpoint is served.
import { createServer } from 'node:http';

import { installGracefulShutdown } from '../lifecycle.js';
import { startWorker } from '../worker/worker.js';
import { bootstrap } from './bootstrap.js';

const ctx = await bootstrap({ superviseJobs: true });
await startWorker(ctx);
const server = createServer((_request, response) => {
  response.writeHead(ctx.draining ? 503 : 200, { 'content-type': 'application/json' });
  response.end(JSON.stringify({ status: ctx.draining ? 'draining' : 'ok' }));
});
server.listen(ctx.env.PORT, ctx.env.HOST);

installGracefulShutdown(ctx.logger, [
  async () => {
    ctx.draining = true;
  },
  () => new Promise<void>((resolve) => server.close(() => resolve())),
  () => ctx.close(),
]);
