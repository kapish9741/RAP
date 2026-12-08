// Service worker: precaches the app shell and handles Web Push (ADR-0008). API responses are
// never cached; booking state always comes from the network.
import { cleanupOutdatedCaches, precacheAndRoute } from 'workbox-precaching';

import { setupServiceWorker, type ServiceWorkerScopeLike } from '@roadside/ui/sw';

declare const self: ServiceWorkerScopeLike & {
  __WB_MANIFEST: Array<string | { url: string; revision: string | null }>;
};

precacheAndRoute(self.__WB_MANIFEST);
cleanupOutdatedCaches();
setupServiceWorker(self);
