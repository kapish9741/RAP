import { createAppContext, type AppContext } from '../context.js';
import { loadEnv } from '../env.js';
import { EnvValidationError } from '@roadside/config/env';

/** Loads env and builds the context, turning config errors into a readable message and exit code 1. */
export async function bootstrap(options: { superviseJobs: boolean }): Promise<AppContext> {
  try {
    return await createAppContext(loadEnv(), options);
  } catch (error) {
    if (error instanceof EnvValidationError) {
      process.stderr.write(`${error.message}\n\nSee .env.example at the repo root.\n`);
      process.exit(1);
    }
    throw error;
  }
}
