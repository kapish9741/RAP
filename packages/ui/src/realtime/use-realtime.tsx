import { Wifi, WifiOff } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { io, type Socket } from 'socket.io-client';

import type { ClientToServerEvents, ServerToClientEvents } from '@roadside/contracts';

import { cn } from '../lib/cn.js';

export type ConnectionState = 'connecting' | 'connected' | 'reconnecting' | 'offline';
export type RealtimeSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

export interface UseRealtimeOptions {
  apiUrl: string;
  enabled: boolean;
  /** Guests authenticate the socket with their request token (ADR-0006). */
  guestToken?: string | null | undefined;
  /** Rooms to (re)join after every connect; the server authorises each one. */
  rooms?: string[];
  /**
   * Called on every (re)connect. Sockets are never the source of truth: refetch over REST here
   * (architecture §8.1).
   */
  onConnect?: () => void;
  subscribe?: (socket: RealtimeSocket) => void;
}

/**
 * One WebSocket per screen with exponential backoff + jitter (1 s → 30 s). Cloud Run cuts
 * sockets at least hourly and phones drop off networks, so reconnecting is the normal path.
 */
export function useRealtime(options: UseRealtimeOptions) {
  const [state, setState] = useState<ConnectionState>('connecting');
  const socketRef = useRef<RealtimeSocket | null>(null);
  const latest = useRef(options);
  useEffect(() => {
    latest.current = options;
  });
  const roomsKey = (options.rooms ?? []).join(',');

  useEffect(() => {
    if (!options.enabled) return;
    const socket: RealtimeSocket = io(options.apiUrl, {
      path: '/socket.io',
      transports: ['websocket'],
      withCredentials: true,
      auth: options.guestToken ? { guestToken: options.guestToken } : {},
      reconnectionDelay: 1_000,
      reconnectionDelayMax: 30_000,
      randomizationFactor: 0.5,
    });
    socketRef.current = socket;
    const joinRooms = () => {
      for (const room of latest.current.rooms ?? [])
        socket.emit('room:join', { room }, () => undefined);
    };
    socket.on('connect', () => {
      setState('connected');
      joinRooms();
      latest.current.onConnect?.();
    });
    socket.on('disconnect', () => setState(navigator.onLine ? 'reconnecting' : 'offline'));
    socket.io.on('reconnect_attempt', () => setState('reconnecting'));
    socket.on('connect_error', () => setState(navigator.onLine ? 'reconnecting' : 'offline'));
    // The server is restarting: reconnect promptly instead of waiting for a timeout.
    socket.on('server:draining', () => {
      socket.disconnect();
      setTimeout(() => socket.connect(), 1_000 + Math.random() * 2_000);
    });
    latest.current.subscribe?.(socket);
    return () => {
      socket.disconnect();
      socketRef.current = null;
    };
    // Re-create only when identity or rooms change; callbacks are read through `latest`.
  }, [options.enabled, options.apiUrl, options.guestToken, roomsKey]);

  return { state, socket: socketRef };
}

export function ConnectionIndicator({
  state,
  className,
}: {
  state: ConnectionState;
  className?: string;
}) {
  const { t } = useTranslation();
  const ok = state === 'connected';
  const Icon = ok ? Wifi : WifiOff;
  return (
    <span
      role="status"
      className={cn(
        'inline-flex items-center gap-1 text-xs',
        ok ? 'text-muted-foreground' : 'text-warning',
        className,
      )}
      title={t(`connection.${state}`)}
    >
      <Icon className="size-3.5" />
      <span className="sr-only sm:not-sr-only">{t(`connection.${state}`)}</span>
    </span>
  );
}
