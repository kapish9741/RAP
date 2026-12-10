import type { FastifyError, FastifyInstance } from 'fastify';
import { hasZodFastifySchemaValidationErrors } from 'fastify-type-provider-zod';

import { ForbiddenError } from '@roadside/auth';
import { TransitionError } from '@roadside/domain';
import { UploadRejectedError } from '@roadside/storage';
import { errorStatus, type ApiError, type ErrorCode } from '@roadside/contracts';

import { AppError } from '../../errors.js';
import { captureError } from '../../infra/sentry.js';

function body(
  code: ErrorCode,
  message: string,
  requestId: string,
  fields?: Record<string, string[]>,
): ApiError {
  return { error: { code, message, requestId, ...(fields ? { fields } : {}) } };
}

/** Maps every error to the shared envelope. Internal details are logged, never returned. */
export function registerErrorHandler(app: FastifyInstance): void {
  app.setErrorHandler((error: FastifyError, request, reply) => {
    if (error instanceof AppError) {
      return reply
        .status(errorStatus[error.code])
        .send(body(error.code, error.message, request.id, error.fields));
    }
    if (error instanceof TransitionError) {
      return reply
        .status(409)
        .send(body('STATE_CONFLICT', 'That action is not allowed right now', request.id));
    }
    if (error instanceof UploadRejectedError) {
      return reply
        .status(400)
        .send(body('VALIDATION', 'File rejected', request.id, { file: [error.reason] }));
    }
    if (error instanceof ForbiddenError) {
      return reply
        .status(403)
        .send(body('FORBIDDEN', 'You are not allowed to do this', request.id));
    }
    if (hasZodFastifySchemaValidationErrors(error)) {
      const fields: Record<string, string[]> = {};
      for (const issue of error.validation) {
        const key = issue.instancePath.replace(/^\//, '').replaceAll('/', '.') || '(root)';
        (fields[key] ??= []).push(issue.message ?? 'Invalid value');
      }
      return reply.status(400).send(body('VALIDATION', 'Request is invalid', request.id, fields));
    }
    if (error.statusCode === 429) {
      return reply
        .status(429)
        .send(body('RATE_LIMITED', 'Too many requests, slow down', request.id));
    }
    if (error.statusCode && error.statusCode >= 400 && error.statusCode < 500) {
      // Fastify's own client errors (bad JSON, unsupported media type, body too large).
      return reply
        .status(error.statusCode)
        .send(body('VALIDATION', 'Request is invalid', request.id));
    }

    request.log.error({ err: error }, 'unhandled error');
    captureError(error, { requestId: request.id, route: request.routeOptions.url ?? 'unknown' });
    return reply.status(500).send(body('INTERNAL', 'Something went wrong', request.id));
  });

  app.setNotFoundHandler((request, reply) => {
    return reply.status(404).send(body('NOT_FOUND', 'Not found', request.id));
  });
}
