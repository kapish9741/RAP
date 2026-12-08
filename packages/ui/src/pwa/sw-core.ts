// Service-worker behaviour shared by the three apps. Written against minimal local types so it
// compiles alongside the DOM lib; each app's src/sw.ts passes its real `self`.

interface NotificationLike {
  data?: { url?: string };
  close(): void;
}
interface ExtendableEventLike {
  waitUntil(p: Promise<unknown>): void;
}
interface PushEventLike extends ExtendableEventLike {
  data: { json(): unknown } | null;
}
interface NotificationEventLike extends ExtendableEventLike {
  notification: NotificationLike;
}
interface WindowClientLike {
  url: string;
  focus(): Promise<unknown>;
  navigate(url: string): Promise<unknown>;
}

export interface ServiceWorkerScopeLike {
  registration: { showNotification(title: string, options: object): Promise<void> };
  clients: {
    matchAll(o: {
      type: 'window';
      includeUncontrolled: boolean;
    }): Promise<readonly WindowClientLike[]>;
    openWindow(url: string): Promise<unknown>;
    claim(): Promise<void>;
  };
  location: { origin: string };
  skipWaiting(): Promise<void>;
  addEventListener(type: 'push', fn: (e: PushEventLike) => void): void;
  addEventListener(type: 'notificationclick', fn: (e: NotificationEventLike) => void): void;
  addEventListener(type: 'activate', fn: (e: ExtendableEventLike) => void): void;
  addEventListener(type: 'install', fn: (e: ExtendableEventLike) => void): void;
}

interface PushPayload {
  title: string;
  body: string;
  url?: string;
  kind?: string;
}

/** Push → notification, and notification tap → focus/open the right page (ADR-0008). */
export function setupServiceWorker(sw: ServiceWorkerScopeLike): void {
  // New versions activate immediately; a stale SW must never serve old dispatch UI.
  sw.addEventListener('install', (e) => e.waitUntil(sw.skipWaiting()));
  sw.addEventListener('activate', (e) => e.waitUntil(sw.clients.claim()));

  sw.addEventListener('push', (event) => {
    let payload: PushPayload = { title: 'Roadside', body: '' };
    try {
      payload = { ...payload, ...(event.data?.json() as PushPayload) };
    } catch {
      // Unparseable payload: still show something rather than nothing.
    }
    const offer = payload.kind === 'OFFER_NEW';
    event.waitUntil(
      sw.registration.showNotification(payload.title, {
        body: payload.body,
        data: { url: payload.url ?? '/' },
        tag: payload.kind ?? 'roadside',
        // Offers must be noticed: keep them on screen and buzz again for each one.
        renotify: offer,
        requireInteraction: offer,
        vibrate: offer ? [300, 100, 300, 100, 600] : [200],
        icon: '/icons/icon-192.png',
        badge: '/icons/icon-192.png',
        lang: 'en',
      }),
    );
  });

  sw.addEventListener('notificationclick', (event) => {
    event.notification.close();
    const target = new URL(event.notification.data?.url ?? '/', sw.location.origin).href;
    event.waitUntil(
      sw.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (windows) => {
        const existing = windows[0];
        if (existing) {
          await existing.focus();
          if (existing.url !== target) await existing.navigate(target);
          return;
        }
        await sw.clients.openWindow(target);
      }),
    );
  });
}
