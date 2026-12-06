import { z } from 'zod';

export const dependencyStatusSchema = z.enum(['up', 'down', 'degraded']);

export const readinessSchema = z.object({
  status: z.enum(['ready', 'degraded', 'not_ready']),
  checks: z.object({
    database: dependencyStatusSchema,
    redis: dependencyStatusSchema,
    jobs: dependencyStatusSchema,
  }),
});
export type Readiness = z.infer<typeof readinessSchema>;
