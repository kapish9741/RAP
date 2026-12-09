import type { BookingMechanicView, OfferView } from '@roadside/contracts';
import { eq, schema, type Database } from '@roadside/database';
import type { Point } from '@roadside/domain';
import type { RoutingProvider } from '@roadside/geospatial';

import type { BotAccount } from './bots.js';
import type { ApiClient } from './http.js';
import { createPath } from './movement.js';

export interface BotBehaviour {
  /** Chance of accepting an offer (otherwise it is declined). */
  acceptProbability: number;
  /** Seconds a bot "thinks" before answering an offer. */
  decisionDelayS: [number, number];
  /** Driving speed; keep under 150 km/h (41 m/s) or the plausibility checks flag it. */
  speedMps: number;
  idleHeartbeatS: number;
  movingUpdateS: number;
  offerPollS: number;
  /** Time from arrival to entering the PIN. */
  pinDelayS: number;
  /** Time spent fixing the vehicle (or loading it for a tow). */
  serviceS: [number, number];
}

export const DEFAULT_BEHAVIOUR: BotBehaviour = {
  acceptProbability: 0.8,
  decisionDelayS: [3, 12],
  speedMps: 8.3, // ~30 km/h in town
  idleHeartbeatS: 25,
  movingUpdateS: 5,
  offerPollS: 3,
  pinDelayS: 10,
  serviceS: [30, 90],
};

export type BotState =
  'starting' | 'idle' | 'deciding' | 'travelling' | 'working' | 'towing' | 'stopped' | 'failed';

export interface BotLogger {
  info(obj: object, msg: string): void;
  warn(obj: object, msg: string): void;
}

export interface BotDeps {
  api: ApiClient;
  db: Database;
  routing: RoutingProvider;
  behaviour: BotBehaviour;
  logger: BotLogger;
  random?: () => number;
}

class Stopped extends Error {}

/**
 * One demo mechanic, driven entirely through the public API so the simulation exercises the
 * same dispatch, booking and realtime paths as real mechanics (architecture §13).
 */
export class Bot {
  state: BotState = 'starting';
  jobsCompleted = 0;
  private position: Point;
  private stopped = false;
  private readonly random: () => number;

  constructor(
    readonly account: BotAccount,
    private readonly deps: BotDeps,
  ) {
    this.position = account.base;
    this.random = deps.random ?? Math.random;
  }

  stop(): void {
    this.stopped = true;
  }

  private async sleep(seconds: number): Promise<void> {
    const until = Date.now() + seconds * 1000;
    while (Date.now() < until) {
      if (this.stopped) throw new Stopped();
      await new Promise((r) => setTimeout(r, Math.min(250, until - Date.now())));
    }
    if (this.stopped) throw new Stopped();
  }

  private between([min, max]: [number, number]): number {
    return min + (max - min) * this.random();
  }

  private fix() {
    return {
      lat: this.position.lat,
      lng: this.position.lng,
      accuracyM: 8 + Math.round(this.random() * 10),
      recordedAt: Date.now(),
    };
  }

  private async sendLocation(): Promise<void> {
    await this.deps.api.post('/v1/mechanic/location', this.fix(), { idempotent: false });
  }

  async run(): Promise<void> {
    const { api, logger } = this.deps;
    try {
      const signIn = await api.post('/v1/auth/sign-in/email', {
        email: this.account.email,
        password: this.account.password,
      });
      if (signIn.status !== 200) throw new Error(`sign-in failed (${signIn.status})`);
      const online = await api.post('/v1/mechanic/presence', { online: true, fix: this.fix() });
      if (online.status !== 200) throw new Error(`could not go online (${online.status})`);
      logger.info({ bot: this.account.name }, 'bot online');

      let sinceHeartbeat = 0;
      for (;;) {
        this.state = 'idle';
        const active = await api.get<{ booking: BookingMechanicView | null }>(
          '/v1/mechanic/bookings/active',
        );
        if (active.body?.booking) {
          await this.doJob(active.body.booking);
          await this.sleep(0.2); // always yield, so stop() is honoured even on a fast path
          continue;
        }
        const offers = await api.get<OfferView[]>('/v1/mechanic/offers');
        const offer = offers.status === 200 ? offers.body[0] : undefined;
        if (offer) {
          await this.answer(offer);
          continue;
        }
        await this.sleep(this.deps.behaviour.offerPollS);
        sinceHeartbeat += this.deps.behaviour.offerPollS;
        if (sinceHeartbeat >= this.deps.behaviour.idleHeartbeatS) {
          sinceHeartbeat = 0;
          await this.sendLocation();
        }
      }
    } catch (error) {
      if (!(error instanceof Stopped)) {
        this.state = 'failed';
        logger.warn({ bot: this.account.name, err: error }, 'bot failed');
      }
    } finally {
      await api.post('/v1/mechanic/presence', { online: false }).catch(() => undefined);
      if (this.state !== 'failed') this.state = 'stopped';
    }
  }

  private async answer(offer: OfferView): Promise<void> {
    this.state = 'deciding';
    await this.sleep(this.between(this.deps.behaviour.decisionDelayS));
    if (this.random() >= this.deps.behaviour.acceptProbability) {
      await this.deps.api.post(`/v1/offers/${offer.id}/reject`, { reason: 'demo bot declined' });
      return;
    }
    const accepted = await this.deps.api.post<BookingMechanicView>(`/v1/offers/${offer.id}/accept`);
    if (accepted.status === 200) await this.doJob(accepted.body);
  }

  /** Moves along the routed path, sending fixes, until arrival (or the booking ends). */
  private async drive(bookingId: string, to: Point): Promise<boolean> {
    const route = await this.deps.routing.route(this.position, to);
    const path = createPath(route.coordinates);
    const started = Date.now();
    let ticks = 0;
    for (;;) {
      await this.sleep(this.deps.behaviour.movingUpdateS);
      const { point, arrived } = path.positionAt(
        (Date.now() - started) / 1000,
        this.deps.behaviour.speedMps,
      );
      this.position = point;
      await this.sendLocation();
      if (arrived) return true;
      if (++ticks % 4 === 0 && !(await this.stillActive(bookingId))) return false;
    }
  }

  private async stillActive(bookingId: string): Promise<boolean> {
    const view = await this.deps.api.get<{ status: string }>(`/v1/bookings/${bookingId}`);
    return view.status === 200 && !view.body.status.startsWith('CANCELLED');
  }

  private async transition(bookingId: string, event: string): Promise<BookingMechanicView | null> {
    const res = await this.deps.api.post<BookingMechanicView>(
      `/v1/bookings/${bookingId}/transitions`,
      { event },
    );
    return res.status === 200 ? res.body : null;
  }

  private async doJob(initial: BookingMechanicView): Promise<void> {
    const id = initial.id;
    let booking: BookingMechanicView | null = initial;
    this.deps.logger.info({ bot: this.account.name, bookingId: id }, 'bot took a job');

    if (booking.status === 'ASSIGNED') booking = await this.transition(id, 'START_TRAVEL');
    if (booking?.status === 'EN_ROUTE') {
      this.state = 'travelling';
      if (!(await this.drive(id, initial.pickup))) return;
      booking = await this.transition(id, 'ARRIVE');
    }
    if (booking?.status === 'ARRIVED') {
      await this.sleep(this.deps.behaviour.pinDelayS);
      // Stand-in for the customer reading the PIN aloud: the simulator may look it up.
      const [row] = await this.deps.db
        .select({ pin: schema.bookings.startPin })
        .from(schema.bookings)
        .where(eq(schema.bookings.id, id));
      const res = await this.deps.api.post<BookingMechanicView>(
        `/v1/bookings/${id}/pin`,
        { pin: row?.pin },
        { idempotent: false },
      );
      booking = res.status === 200 ? res.body : null;
    }
    if (!booking) return;

    if (booking.kind === 'TOWING') {
      this.state = 'towing';
      await this.sleep(this.between(this.deps.behaviour.serviceS));
      if (booking.status === 'VEHICLE_LOADED') booking = await this.transition(id, 'START_TRANSIT');
      if (booking?.status === 'IN_TRANSIT_TO_GARAGE' && initial.dropoff) {
        if (!(await this.drive(id, initial.dropoff))) return;
        booking = await this.transition(id, 'DELIVER');
      }
    } else if (booking.status === 'IN_SERVICE') {
      this.state = 'working';
      await this.sleep(this.between(this.deps.behaviour.serviceS));
    }
    if (booking?.status === 'IN_SERVICE' || booking?.status === 'DELIVERED') {
      booking = await this.transition(id, 'COMPLETE');
      if (booking) this.jobsCompleted += 1;
    }
    // Like a real mechanic: take cash for the billed amount and record it.
    if (booking?.status === 'COMPLETED' && booking.payment?.status === 'PENDING') {
      await this.deps.api.post(`/v1/bookings/${id}/payment/record`, {
        method: 'CASH',
        amountPaise: booking.payment.amountPaise,
      });
    }
  }
}
