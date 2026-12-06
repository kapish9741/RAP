import { createApiClient } from '@roadside/ui';

// Checked by hand rather than with zod so zod stays out of the first-load bundle.
const rawApiUrl: unknown = import.meta.env.VITE_API_URL;
if (typeof rawApiUrl !== 'string' || !URL.canParse(rawApiUrl)) {
  throw new Error('VITE_API_URL must be set to the API origin (see .env.example)');
}

export const apiUrl = rawApiUrl;
export const api = createApiClient(apiUrl);
