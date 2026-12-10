// api.DOMAIN → Cloud Run (ADR-0011). Forwards HTTP and WebSocket upgrades, proves to the API that
// traffic came through here (X-Origin-Auth), and passes the visitor's IP in X-Client-IP.
// Secrets/vars (set with wrangler, never committed): ORIGIN_URL, ORIGIN_AUTH_SECRET.

/** Headers a visitor must never be able to set themselves. */
const STRIPPED = [
  'x-origin-auth',
  'x-client-ip',
  'x-forwarded-for',
  'x-forwarded-host',
  'forwarded',
];

export function toOrigin(request, env) {
  const incoming = new URL(request.url);
  const target = new URL(incoming.pathname + incoming.search, env.ORIGIN_URL);
  const headers = new Headers(request.headers);
  for (const name of STRIPPED) headers.delete(name);
  headers.set('x-origin-auth', env.ORIGIN_AUTH_SECRET);
  const ip = request.headers.get('cf-connecting-ip');
  if (ip) headers.set('x-client-ip', ip);
  // Host follows the target URL automatically; redirects go back to the browser unchanged.
  return new Request(target, {
    method: request.method,
    headers,
    body: request.body,
    redirect: 'manual',
  });
}

export default {
  async fetch(request, env) {
    if (!env.ORIGIN_URL || !env.ORIGIN_AUTH_SECRET) {
      return new Response('Proxy not configured', { status: 503 });
    }
    try {
      // A WebSocket upgrade passes straight through: fetch() returns the 101 with the socket.
      return await fetch(toOrigin(request, env));
    } catch {
      return Response.json(
        { error: { code: 'SERVICE_UNAVAILABLE', message: 'Service unavailable', requestId: null } },
        { status: 502 },
      );
    }
  },
};
