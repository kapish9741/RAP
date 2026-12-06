import { timestamp, uuid } from 'drizzle-orm/pg-core';

import { newId } from '../ids.js';

export const id = () =>
  uuid('id')
    .primaryKey()
    .$defaultFn(() => newId());

/** `updated_at` is maintained by the `set_updated_at` trigger, so raw SQL updates stay correct too. */
export const timestamps = {
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
};
