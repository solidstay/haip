import { Injectable, Inject, Logger, OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { properties } from '@telivityhaip/database';
import { DRIZZLE } from '../../database/database.module';
import { HousekeepingService } from './housekeeping.service';

@Injectable()
export class TurnoverReconciliationService implements OnApplicationBootstrap, OnApplicationShutdown {
  private timer?: ReturnType<typeof setInterval>;
  private running = false;
  private readonly logger = new Logger(TurnoverReconciliationService.name);

  constructor(@Inject(DRIZZLE) private readonly db: any, private readonly housekeeping: HousekeepingService) {}

  onApplicationBootstrap() {
    this.timer = setInterval(() => { void this.refresh(); }, 60_000);
    this.timer.unref();
  }

  onApplicationShutdown() {
    clearInterval(this.timer);
  }

  private async refresh() {
    if (this.running) return;
    this.running = true;
    try {
      const active: { id: string }[] = await this.db.select({ id: properties.id })
        .from(properties).where(eq(properties.isActive, true));
      for (const property of active) {
        try {
          await this.housekeeping.autoInspectDueRooms(property.id);
        } catch {
          this.logger.warn('Could not run automatic inspections for property ' + property.id);
        }
        try {
          await this.housekeeping.syncUpcomingTurnovers(property.id);
        } catch {
          this.logger.warn('Could not reconcile turnovers for property ' + property.id);
        }
      }
    } catch {
      this.logger.warn('Could not list properties for turnover reconciliation');
    } finally {
      this.running = false;
    }
  }
}
