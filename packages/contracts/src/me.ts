import { z } from 'zod';

import { localeSchema, roleSchema } from './common.js';

export const meSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  email: z.email(),
  emailVerified: z.boolean(),
  role: roleSchema,
  preferredLocale: localeSchema,
});
export type Me = z.infer<typeof meSchema>;
