import { errorCodes, type ErrorCode } from '@roadside/contracts/codes';

function isErrorCode(value: unknown): value is ErrorCode {
  return typeof value === 'string' && (errorCodes as readonly string[]).includes(value);
}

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
          // FormData sets its own multipart boundary; everything else is JSON.
          ...(init.body !== undefined && !(init.body instanceof FormData)
            ? { 'content-type': 'application/json' }
            : {}),
          ...init.headers,
        },
      });
    } catch {
      throw new ApiRequestError(0, 'NETWORK');
    }
    if (response.status === 204) return undefined as T;
    if (response.ok) return (await response.json()) as T;

    const body = (await response.json().catch(() => null)) as {
      error?: { code?: unknown; requestId?: unknown };
    } | null;
    const code = body?.error?.code;
    const requestId = typeof body?.error?.requestId === 'string' ? body.error.requestId : undefined;
    throw isErrorCode(code)
      ? new ApiRequestError(response.status, code, requestId)
      : new ApiRequestError(response.status, 'INTERNAL', requestId);
  };
}

export type ApiClient = ReturnType<typeof createApiClient>;

/** JSON body helper: `api('/v1/x', json('POST', body))`. */
export function json(method: 'POST' | 'PUT' | 'PATCH' | 'DELETE', body?: unknown): RequestInit {
  return { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) };
}
