import type { Database } from '@roadside/database';
import type { RoutingProvider } from '@roadside/geospatial';

import { Bot, DEFAULT_BEHAVIOUR, type BotBehaviour, type BotLogger, type BotState } from './bot.js';
import { ensureBots } from './bots.js';
import { createDemoRequest } from './customers.js';
import { assertSimulatorAllowed } from './guard.js';
import { ApiClient } from './http.js';

export interface SimulatorEnvironment {
  appEnv: string;
  enabled?: boolean | undefined;
  /** Where the API is reachable from this process (loopback when run inside the server). */
  baseUrl: string;
  mechanicOrigin: string;
  customerOrigin: string;
  /** e.g. the X-Origin-Auth secret when the API sits behind the Cloudflare proxy. */
  extraHeaders?: Record<string, string>;
  db: Database;
  routing: RoutingProvider;
  logger: BotLogger;
}

export interface RunConfig {
  bots: number;
  /** Stops by itself after this long, so a forgotten demo doesn't keep billing (ADR-0016). */
  durationS: number;
  /** Create a demo breakdown every N seconds; 0 disables simulated customers. */
  customersEveryS: number;
  behaviour?: Partial<BotBehaviour>;
}

export interface SimulatorStatus {
  running: boolean;
  startedAt: string | null;
  stopsAt: string | null;
  requestsCreated: number;
  bots: Array<{ name: string; state: BotState; jobsCompleted: number }>;
}

export class Simulator {
  private bots: Bot[] = [];
  private timers: NodeJS.Timeout[] = [];
  private runs: Array<Promise<void>> = [];
  private startedAt: Date | null = null;
  private stopsAt: Date | null = null;
  private requestsCreated = 0;

  constructor(private readonly env: SimulatorEnvironment) {
    assertSimulatorAllowed({ APP_ENV: env.appEnv, SIMULATOR_ENABLED: env.enabled });
  }

  /** The bot accounts of the current run (their bases, ids), e.g. to stage a nearby breakdown. */
  get accounts() {
    return this.bots.map((b) => b.account);
  }

  get running(): boolean {
    return this.startedAt !== null;
  }

  async start(config: RunConfig): Promise<SimulatorStatus> {
    assertSimulatorAllowed({ APP_ENV: this.env.appEnv, SIMULATOR_ENABLED: this.env.enabled });
    if (this.running) return this.status();
    if (config.bots < 1 || config.bots > 30) throw new Error('bots must be between 1 and 30');
    const behaviour = { ...DEFAULT_BEHAVIOUR, ...config.behaviour };
    const accounts = await ensureBots(this.env.db, config.bots);

    this.startedAt = new Date();
    this.stopsAt = new Date(Date.now() + config.durationS * 1000);
    this.requestsCreated = 0;
    this.bots = accounts.map(
      (account) =>
        new Bot(account, {
          api: new ApiClient(this.env.baseUrl, this.env.mechanicOrigin, this.env.extraHeaders),
          db: this.env.db,
          routing: this.env.routing,
          behaviour,
          logger: this.env.logger,
        }),
    );
    this.runs = this.bots.map((bot) => bot.run());

    if (config.customersEveryS > 0) {
      const customers = new ApiClient(
        this.env.baseUrl,
        this.env.customerOrigin,
        this.env.extraHeaders,
      );
      this.timers.push(
        setInterval(() => {
          void createDemoRequest(customers, this.env.db)
            .then((id) => {
              if (id) this.requestsCreated += 1;
            })
            .catch((err: unknown) => this.env.logger.warn({ err }, 'demo request failed'));
        }, config.customersEveryS * 1000),
      );
    }
    this.timers.push(setTimeout(() => void this.stop(), config.durationS * 1000));
    this.env.logger.info({ bots: config.bots, durationS: config.durationS }, 'simulator started');
    return this.status();
  }

  /** Takes every bot offline and waits for them to finish what they were sending. */
  async stop(): Promise<SimulatorStatus> {
    this.timers.forEach((t) => clearTimeout(t));
    this.timers = [];
    this.bots.forEach((b) => b.stop());
    await Promise.allSettled(this.runs);
    const final = this.status();
    this.startedAt = null;
    this.stopsAt = null;
    this.env.logger.info({}, 'simulator stopped');
    return { ...final, running: false };
  }

  status(): SimulatorStatus {
    return {
      running: this.running,
      startedAt: this.startedAt?.toISOString() ?? null,
      stopsAt: this.stopsAt?.toISOString() ?? null,
      requestsCreated: this.requestsCreated,
      bots: this.bots.map((b) => ({
        name: b.account.name,
        state: b.state,
        jobsCompleted: b.jobsCompleted,
      })),
    };
  }
}
