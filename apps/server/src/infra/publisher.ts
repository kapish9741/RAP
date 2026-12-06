import { Emitter } from '@socket.io/redis-emitter';
import type { Redis } from 'ioredis';

/**
 * Emits socket events from any process (api, worker) through Redis, so modules never import
 * the realtime server (ADR-0001, ADR-0007). Delivery is best effort; clients resync over REST.
 */
export interface RealtimePublisher {
  toRoom(room: string, event: string, payload: unknown): void;
}

export function createRealtimePublisher(redis: Redis): RealtimePublisher {
  const emitter = new Emitter(redis);
  return {
    toRoom(room, event, payload) {
      emitter.to(room).emit(event, payload);
    },
  };
}

export const rooms = {
  user: (userId: string) => `user:${userId}`,
  admin: 'admin',
} as const;
