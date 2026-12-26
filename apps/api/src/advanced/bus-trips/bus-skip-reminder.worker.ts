import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../../prisma/prisma.service';
import { TenantConnectionManager } from '../../prisma/tenant-connection.service';
import { TenantContextStore } from '../../prisma/tenant-context';
import { withPlatform } from '../../prisma/tenant.helpers';
import { BusTripService } from './bus-trip.service';

const TICK_MS = 60_000;

/**
 * Reminds parents of a not-riding day, about 30 minutes before the bus reaches their stop. Once a
 * minute it looks for schools with a reminder still to send around today and lets each school's
 * own clock decide. Several API copies are safe: a reminder is claimed before it is sent.
 * BUS_SKIP_REMINDERS=0 turns it off (tests drive {@link tick} themselves).
 */
@Injectable()
export class BusSkipReminderWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(BusSkipReminderWorker.name);
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly connections: TenantConnectionManager,
    private readonly service: BusTripService,
    private readonly config: ConfigService,
  ) {}

  onModuleInit(): void {
    if (this.config.get<string>('BUS_SKIP_REMINDERS') === '0') return;
    this.timer = setInterval(() => void this.tick(), TICK_MS);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  /** One pass over the schools with a reminder waiting. Returns how many went out. */
  async tick(now = new Date()): Promise<number> {
    if (this.running) return 0;
    this.running = true;
    try {
      const shared = await withPlatform(
        this.prisma,
        (tx) =>
          tx.$queryRaw<{ tenantId: string }[]>`
          SELECT DISTINCT s."tenantId" FROM "StudentBusSkip" s
          JOIN "Tenant" t ON t."id" = s."tenantId"
          WHERE s."remind" AND s."remindedAt" IS NULL AND t."status" = 'ACTIVE'
            AND s."date" BETWEEN (${now}::timestamptz - interval '1 day')::date
                             AND (${now}::timestamptz + interval '1 day')::date`,
      );
      const tenants = new Set([
        ...shared.map((r) => r.tenantId),
        ...this.connections.siloedTenantIds(),
      ]);
      let sent = 0;
      for (const tenantId of tenants) {
        try {
          sent += await TenantContextStore.run({ tenantId }, () =>
            this.service.sendDueReminders(now),
          );
        } catch (e) {
          this.logger.warn(
            `Not-riding reminders for school ${tenantId} failed: ${e instanceof Error ? e.message : String(e)}`,
          );
        }
      }
      if (sent > 0) this.logger.log(`Sent ${sent} not-riding reminder(s)`);
      return sent;
    } catch (e) {
      this.logger.error(
        `Not-riding reminder check failed: ${e instanceof Error ? e.message : String(e)}`,
      );
      return 0;
    } finally {
      this.running = false;
    }
  }
}
