import { z } from 'zod';

/** Deployment environment. The simulator refuses to start when this is `production`. */
export const appEnvSchema = z.enum(['local', 'test', 'staging', 'production']);
export type AppEnv = z.infer<typeof appEnvSchema>;

export class EnvValidationError extends Error {
  readonly issues: readonly string[];

  constructor(issues: readonly string[]) {
    super(
      `Invalid environment configuration:\n${issues.map((issue) => `  - ${issue}`).join('\n')}`,
    );
    this.name = 'EnvValidationError';
    this.issues = issues;
  }
}

type EnvSource = Record<string, string | undefined>;

/**
 * Parses environment variables against a Zod object schema and fails fast with every problem listed.
 * Messages name the variable and the rule but never echo the received value, because it may be a secret.
 */
export function parseEnv<TShape extends z.ZodRawShape>(
  schema: z.ZodObject<TShape>,
  source: EnvSource = process.env,
): z.infer<z.ZodObject<TShape>> {
  // `KEY=` in a .env file means "not set", so empty strings count as missing.
  const normalised = Object.fromEntries(
    Object.entries(source).map(([key, value]) => [key, value === '' ? undefined : value]),
  );
  const result = schema.safeParse(normalised, { reportInput: false });
  if (result.success) return result.data;

  const issues = result.error.issues.map((issue) => {
    const key = issue.path.join('.') || '(root)';
    return issue.code === 'invalid_type' && issue.input === undefined
      ? `${key}: is required`
      : `${key}: ${issue.message}`;
  });
  throw new EnvValidationError(issues);
}

/** Returns the variable names a schema declares, used to check `.env.example` stays in sync. */
export function envKeys(schema: z.ZodObject): string[] {
  return Object.keys(schema.shape).sort();
}
