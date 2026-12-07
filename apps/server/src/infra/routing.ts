import type { Redis } from 'ioredis';
import type { Logger } from 'pino';

import { approximateRouting, createOrsRouting, type RoutingProvider } from '@roadside/geospatial';

/** ORS when a key is configured, otherwise labelled approximations only (ADR-0010). */
export function createRouting(
  apiKey: string | undefined,
  redis: Redis,
  logger: Logger,
): RoutingProvider {
  if (!apiKey) {
    logger.warn('ORS_API_KEY not set: all ETAs will be approximate');
    return approximateRouting;
  }
  return createOrsRouting({
    apiKey,
    cache: {
      get: (key) => redis.get(key),
      set: async (key, value, ttl) => {
        await redis.set(key, value, 'EX', ttl);
      },
    },
    onError: (err) => logger.warn({ err }, 'routing provider failed; using approximation'),
  });
}
