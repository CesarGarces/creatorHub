import {
  Injectable,
  type OnModuleDestroy,
  type OnModuleInit,
} from "@nestjs/common";
import { Logger } from "@creator-hub/shared-utils";
import { HoldService } from "./hold.service";

const DEFAULT_INTERVAL_MINUTES = 15;
/** First run shortly after boot, so restarts don't delay cleanup. */
const FIRST_RUN_DELAY_MS = 30_000;

/**
 * Periodically removes expired held images: workflows abandoned without
 * "Save asset" or "Leave anyway" (crashed tab, lost network while leaving),
 * and results that finished after their workflow was discarded.
 *
 * THUMBNAIL_HOLD_SWEEP_MINUTES sets the period (0 disables it, e.g. when a
 * bucket lifecycle rule on `holds/` plus a DB job handle it instead).
 * Sweeps are idempotent, so several API instances may run them.
 */
@Injectable()
export class HoldSweeperService implements OnModuleInit, OnModuleDestroy {
  private logger = new Logger("HoldSweeper");
  private timer: ReturnType<typeof setInterval> | null = null;
  private firstRun: ReturnType<typeof setTimeout> | null = null;
  private running = false;

  constructor(private holds: HoldService) {}

  intervalMs(): number {
    const raw = process.env.THUMBNAIL_HOLD_SWEEP_MINUTES;
    const minutes = raw === undefined ? DEFAULT_INTERVAL_MINUTES : Number(raw);
    return Number.isFinite(minutes) && minutes > 0 ? minutes * 60_000 : 0;
  }

  onModuleInit(): void {
    const every = this.intervalMs();
    if (!every) {
      this.logger.info("Held image sweeper disabled");
      return;
    }
    this.firstRun = setTimeout(() => void this.sweep(), FIRST_RUN_DELAY_MS);
    this.timer = setInterval(() => void this.sweep(), every);
    // Never keep the process alive just for the sweeper.
    this.firstRun.unref?.();
    this.timer.unref?.();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
    if (this.firstRun) clearTimeout(this.firstRun);
    this.timer = null;
    this.firstRun = null;
  }

  /** One sweep; overlapping runs are skipped. */
  async sweep(): Promise<number> {
    if (this.running) return 0;
    this.running = true;
    try {
      return await this.holds.sweepExpired();
    } catch (error) {
      this.logger.error("Held image sweep failed", {
        error: (error as Error).message,
      });
      return 0;
    } finally {
      this.running = false;
    }
  }
}
