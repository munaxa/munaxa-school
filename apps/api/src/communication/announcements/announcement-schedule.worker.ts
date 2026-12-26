import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AnnouncementRepository, type ReleasedAnnouncement } from './announcement.repository';
import { AnnouncementService } from './announcement.service';
import { TenantConnectionManager } from '../../prisma/tenant-connection.service';
import { TenantContextStore } from '../../prisma/tenant-context';

const TICK_MS = 60_000;
const BATCH = 20;

/**
 * Sends planned announcements on time (like Munaxa Work): once a minute it marks the due ones of
 * active schools as sent and tells their audience. Runs inside the API (no extra service, no extra
 * cost). Several API copies are safe: the conditional update decides which copy tells the phones.
 * While the API is off nothing goes out; the first check after it starts sends what is due.
 * ANNOUNCEMENT_SCHEDULER=0 turns it off (tests drive {@link tick} themselves).
 */
@Injectable()
export class AnnouncementScheduleWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(AnnouncementScheduleWorker.name);
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(
    private readonly repo: AnnouncementRepository,
    private readonly service: AnnouncementService,
    private readonly connections: TenantConnectionManager,
    private readonly config: ConfigService,
  ) {}

  onModuleInit(): void {
    if (this.config.get<string>('ANNOUNCEMENT_SCHEDULER') === '0') return;
    this.timer = setInterval(() => void this.tick(), TICK_MS);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  /** One pass. Returns how many announcements went out. */
  async tick(): Promise<number> {
    if (this.running) return 0;
    this.running = true;
    try {
      let sent = 0;
      sent += await this.tell(await this.repo.releaseDueShared(BATCH));
      for (const tenantId of this.connections.siloedTenantIds()) {
        sent += await this.tell(await this.repo.releaseDueForTenant(tenantId, BATCH));
      }
      if (sent > 0) this.logger.log(`Sent ${sent} planned announcement(s)`);
      return sent;
    } catch (e) {
      this.logger.error(`Announcement check failed: ${e instanceof Error ? e.message : String(e)}`);
      return 0;
    } finally {
      this.running = false;
    }
  }

  private async tell(released: ReleasedAnnouncement[]): Promise<number> {
    let told = 0;
    for (const r of released) {
      await TenantContextStore.run({ tenantId: r.tenantId }, async () => {
        const announcement = await this.repo.findById(r.id);
        // Withdrawn (or deleted) between the check and now: tell nobody.
        if (announcement?.status !== 'SENT') return;
        try {
          const recipients = await this.service.fanOut(announcement);
          this.logger.log(`Planned announcement ${r.id} sent to ${recipients} recipient(s)`);
          told += 1;
        } catch (e) {
          // It is already marked sent: say which one, so the office can be told to send it again.
          this.logger.error(
            `Planned announcement ${r.id} (school ${r.tenantId}) was not delivered: ${e instanceof Error ? e.message : String(e)}`,
          );
        }
      });
    }
    return told;
  }
}
