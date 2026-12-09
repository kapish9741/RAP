import { randomUUID } from 'node:crypto';

/**
 * Minimal API client that behaves like the mechanic app: keeps the session cookie, sends the
 * app Origin and the CSRF header, and an Idempotency-Key on mutations.
 */
export class ApiClient {
  private cookies = new Map<string, string>();

  constructor(
    private readonly baseUrl: string,
    private readonly origin: string,
    private readonly extraHeaders: Record<string, string> = {},
  ) {}

  async request<T>(
    method: 'GET' | 'POST',
    path: string,
    body?: unknown,
    options: { idempotent?: boolean } = {},
  ): Promise<{ status: number; body: T }> {
    const response = await fetch(new URL(path, this.baseUrl), {
      method,
      headers: {
        origin: this.origin,
        'x-requested-with': 'fetch',
        ...(this.cookies.size
          ? { cookie: [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ') }
          : {}),
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
        ...(method === 'POST' && options.idempotent !== false
          ? { 'idempotency-key': randomUUID() }
          : {}),
        ...this.extraHeaders,
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(10_000),
    });
    for (const header of response.headers.getSetCookie()) {
      const [pair] = header.split(';');
      const eq = pair!.indexOf('=');
      if (eq > 0) this.cookies.set(pair!.slice(0, eq), pair!.slice(eq + 1));
    }
    const text = await response.text();
    return { status: response.status, body: (text ? JSON.parse(text) : null) as T };
  }

  get<T>(path: string) {
    return this.request<T>('GET', path);
  }

  post<T>(path: string, body?: unknown, options?: { idempotent?: boolean }) {
    return this.request<T>('POST', path, body ?? {}, options);
  }
}
