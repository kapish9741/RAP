import { timingSafeEqual } from 'node:crypto';

import type { FastifyInstance, FastifyRequest } from 'fastify';

import { AppError } from '../../errors.js';

declare module 'fastify' {
  interface FastifyRequest {
    /** Real client IP: from the trusted proxy header when the origin secret checks out. */
    clientIp: string;
  }
}

const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

export interface SecurityOptions {
  origins: string[];
  originAuthSecret?: string | undefined;
  clientIpHeader?: string | undefined;
}

/**
 * Request-level security (architecture §5.4):
 * 1. Origin lock: behind the Cloudflare Worker, requests without the shared secret are rejected.
 * 2. Client IP: taken from the proxy header only when the secret proved the proxy sent it.
 * 3. CSRF: cookie-authenticated mutations must come from an allowed Origin and carry
 *    `X-Requested-With`, which forces a CORS preflight for cross-site callers.
 */
export function registerSecurity(app: FastifyInstance, options: SecurityOptions): void {
  app.decorateRequest('clientIp', '');

  app.addHook('onRequest', async (request: FastifyRequest) => {
    let trustedProxy = false;
    if (options.originAuthSecret) {
      const presented = request.headers['x-origin-auth'];
      trustedProxy =
        typeof presented === 'string' && safeEqual(presented, options.originAuthSecret);
      if (!trustedProxy && request.url !== '/healthz') {
        throw new AppError('FORBIDDEN', 'Direct access is not allowed');
      }
    }

    const proxyIp = options.clientIpHeader ? request.headers[options.clientIpHeader] : undefined;
    request.clientIp = trustedProxy && typeof proxyIp === 'string' ? proxyIp : request.ip;

    if (!MUTATING.has(request.method)) return;
    const usesCookie =
      typeof request.headers.cookie === 'string' && request.headers.cookie.length > 0;
    const usesBearer = request.headers.authorization?.startsWith('Bearer ') ?? false;
    if (!usesCookie || usesBearer) return;

    const origin = request.headers.origin;
    if (!origin || !options.origins.includes(origin)) {
      throw new AppError('CSRF_REJECTED', 'Request origin is not allowed');
    }
    if (request.headers['x-requested-with'] !== 'fetch') {
      throw new AppError('CSRF_REJECTED', 'Missing X-Requested-With header');
    }
  });
}
