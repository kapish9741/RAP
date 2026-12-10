/**
 * Loads Sentry only when a DSN is configured, as a separate chunk, so first load stays small.
 * No user info, request bodies or replays are collected (architecture §12).
 */
export function initClientSentry(dsn: string | undefined, app: string): void {
  if (!dsn) return;
  void import('@sentry/react').then((Sentry) =>
    Sentry.init({
      dsn,
      environment: import.meta.env.MODE,
      initialScope: { tags: { app } },
      tracesSampleRate: 0,
      dataCollection: {
        userInfo: false,
        cookies: false,
        httpHeaders: false,
        httpBodies: [],
        urlQueryParams: false,
      },
      beforeSend(event) {
        delete event.user;
        if (event.request) delete event.request.headers;
        return event;
      },
    }),
  );
}
