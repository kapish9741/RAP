import { pgEnum } from 'drizzle-orm/pg-core';

import { locales, roles } from '@roadside/contracts';

export const userRole = pgEnum('user_role', roles);
export const locale = pgEnum('locale', locales);
