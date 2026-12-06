import type { ErrorCode } from '@roadside/contracts';

/** An error that is safe to show the client: its code and message go into the response. */
export class AppError extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string,
    readonly fields?: Record<string, string[]>,
  ) {
    super(message);
    this.name = 'AppError';
  }
}
