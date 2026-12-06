// Socket.IO only, on a bare HTTP server with a liveness endpoint for Cloud Run.
import { createServer } from 'node:http';

import { installGracefulShutdown } from '../lifecycle.js';
import { attachRealtime } from '../realtime/server.js';
import { bootstrap } from './bootstrap.js';

const ctx = await bootstrap({ superviseJobs: false });
const server = createServer((request, response) => {
  const ok = request.url === '/healthz' && !ctx.draining;
  response.writeHead(ok ? 200 : 503, { 'content-type': 'application/json' });
  response.end(JSON.stringify({ status: ok ? 'ok' : 'draining' }));
});
const realtime = attachRealtime(server, ctx);
server.listen(ctx.env.PORT, ctx.env.HOST, () =>
  ctx.logger.info({ port: ctx.env.PORT }, 'realtime listening'),
);

installGracefulShutdown(ctx.logger, [
  async () => {
    ctx.draining = true;
  },
  () => realtime.close(),
  () => ctx.close(),
]);
