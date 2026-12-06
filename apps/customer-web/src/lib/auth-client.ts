import { createWebAuthClient } from '@roadside/ui';

import { apiUrl } from './config.js';

/** Imported only by lazily loaded routes, so Better Auth's client is not in the first-load bundle. */
export const authClient = createWebAuthClient(apiUrl);
