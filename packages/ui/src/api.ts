import { apiErrorSchema, type ErrorCode } from '@roadside/contracts';

export class ApiRequestError extends Error {
  constructor(
    readonly status: number,
    readonly code: ErrorCode | 'NETWORK',
    readonly requestId?: string,
  ) {
    super(code);
    this.name = 'ApiRequestError';
  }
}

/**
 * Fetch wrapper for /v1 endpoints: sends cookies, adds the CSRF header the server requires,
 * and turns error envelopes into ApiRequestError with the server's code.
 */
export function createApiClient(baseUrl: string) {
  return async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
    let response: Response;
    try {
      response = await fetch(new URL(path, baseUrl), {
        ...init,
        credentials: 'include',
        headers: {
          'x-requested-with': 'fetch',
          ...(init.body !== undefined ? { 'content-type': 'application/json' } : {}),
          ...init.headers,
        },
      });
    } catch {
      throw new ApiRequestError(0, 'NETWORK');
    }
    if (response.ok) return (await response.json()) as T;

    const parsed = apiErrorSchema.safeParse(await response.json().catch(() => null));
    throw parsed.success
      ? new ApiRequestError(response.status, parsed.data.error.code, parsed.data.error.requestId)
      : new ApiRequestError(response.status, 'INTERNAL');
  };
}

export type ApiClient = ReturnType<typeof createApiClient>;
