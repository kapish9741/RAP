import type { AppContext } from '../../context.js';
import type { OfferDeps } from './offers.js';

/** Everything dispatch, offers and bookings need, built from the app context. */
export function dispatchDeps(ctx: AppContext): OfferDeps {
  return {
    db: ctx.db.db,
    redis: ctx.redis,
    routing: ctx.routing,
    storage: ctx.storage,
    jobs: ctx.jobs,
    publisher: ctx.publisher,
    logger: ctx.logger,
    // Simulated mechanics may serve requests everywhere except production (architecture §13).
    allowSimulated: ctx.env.APP_ENV !== 'production',
    customerAppUrl: ctx.env.CUSTOMER_APP_URL,
  };
}
