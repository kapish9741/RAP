import { createAuthClient } from 'better-auth/react';

/** Better Auth client pointed at our API, with the CSRF header the server requires. */
export function createWebAuthClient(apiUrl: string) {
  return createAuthClient({
    baseURL: apiUrl,
    basePath: '/v1/auth',
    fetchOptions: {
      credentials: 'include',
      headers: { 'x-requested-with': 'fetch' },
    },
  });
}

export type WebAuthClient = ReturnType<typeof createWebAuthClient>;
