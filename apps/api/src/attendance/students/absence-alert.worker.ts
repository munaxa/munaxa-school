import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AbsenceAlertService } from './absence-alert.service';
import { StudentAttendanceRepository, type DueAbsenceAlert } from './student-attendance.repository';
import { TenantConnectionManager } from '../../prisma/tenant-connection.service';
import { TenantContextStore } from '../../prisma/tenant-context';

const TICK_MS = 30_000;
const BATCH = 50;

/**
 * Sends absence alerts once their 10-minute wait is over (or asks the office, when the driver had
 * the student on the bus). Checks every 30 seconds, inside the API (no extra service). Several API
 * copies are safe: each alert is decided under its own lock and only once. While the API is off
 * nothing goes out; an alert from an earlier day is dropped, never sent late.
 * ABSENCE_ALERT_SCHEDULER=0 turns it off (tests drive {@link tick} themselves).
 */
@Injectable()
export class AbsenceAlertWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(AbsenceAlertWorker.name);
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(
    private readonly repo: StudentAttendanceRepository,
    private readonly alerts: AbsenceAlertService,
    private readonly connections: TenantConnectionManager,
    private readonly config: ConfigService,
  ) {}

  onModuleInit(): void {
    if (this.config.get<string>('ABSENCE_ALERT_SCHEDULER') === '0') return;
    this.timer = setInterval(() => void this.tick(), TICK_MS);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  /** One pass. Returns how many alerts were sent and held. */
  async tick(): Promise<{ sent: number; held: number }> {
    const done = { sent: 0, held: 0 };
    if (this.running) return done;
    this.running = true;
    try {
      await this.decide(await this.repo.dueAbsenceAlertsShared(BATCH), done);
      for (const tenantId of this.connections.siloedTenantIds()) {
        await this.decide(await this.repo.dueAbsenceAlertsForTenant(tenantId, BATCH), done);
      }
      if (done.sent + done.held > 0) {
        this.logger.log(`Absence alerts: ${done.sent} sent, ${done.held} held for the office`);
      }
    } catch (e) {
      this.logger.error(
        `Absence alert check failed: ${e instanceof Error ? e.message : String(e)}`,
      );
    } finally {
      this.running = false;
    }
    return done;
  }

  private async decide(due: DueAbsenceAlert[], done: { sent: number; held: number }) {
    for (const alert of due) {
      await TenantContextStore.run({ tenantId: alert.tenantId }, async () => {
        try {
          const outcome = await this.alerts.processDue(alert);
          if (outcome === 'sent') done.sent += 1;
          if (outcome === 'held') done.held += 1;
        } catch (e) {
          this.logger.error(
            `Absence alert ${alert.id} (school ${alert.tenantId}) failed: ${e instanceof Error ? e.message : String(e)}`,
          );
        }
      });
    }
  }
}
