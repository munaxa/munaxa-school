import { Injectable } from '@nestjs/common';
import type { Announcement, Prisma } from '@prisma/client';
import { TenantRepository } from '../../common/tenant.repository';
import { TenantContextStore } from '../../prisma/tenant-context';
import { withPlatform, withTenant, type TxClient } from '../../prisma/tenant.helpers';

/** The states in which an announcement can still be changed, sent or deleted. */
const UNSENT = { in: ['DRAFT', 'SCHEDULED'] as Array<'DRAFT' | 'SCHEDULED'> };

export type AnnouncementWrite = Omit<
  Prisma.AnnouncementUncheckedCreateInput,
  'tenantId' | 'id' | 'createdAt' | 'updatedAt' | 'publishedById'
>;

/** A scheduled announcement the once-a-minute check has just marked sent. */
export interface ReleasedAnnouncement {
  id: string;
  tenantId: string;
}

@Injectable()
export class AnnouncementRepository extends TenantRepository {
  create(data: AnnouncementWrite): Promise<Announcement> {
    return this.run((tx, tenantId) =>
      tx.announcement.create({
        data: { ...data, tenantId, publishedById: TenantContextStore.get()?.actorUserId ?? null },
      }),
    );
  }

  findById(id: string): Promise<Announcement | null> {
    return this.run((tx) => tx.announcement.findFirst({ where: { id } }));
  }

  findMany(where?: Prisma.AnnouncementWhereInput): Promise<Announcement[]> {
    return this.run((tx) =>
      tx.announcement.findMany({ where, orderBy: { createdAt: 'desc' }, take: 100 }),
    );
  }

  sectionExists(sectionId: string): Promise<boolean> {
    return this.run(
      async (tx) => (await tx.section.findFirst({ where: { id: sectionId } })) !== null,
    );
  }

  /**
   * Change a draft or scheduled announcement, in one conditional update so a send racing the edit
   * can never be changed after it went out. Returns the row, or null when it is no longer unsent.
   */
  updateUnsent(id: string, data: Partial<AnnouncementWrite>): Promise<Announcement | null> {
    return this.run(async (tx) => {
      const res = await tx.announcement.updateMany({ where: { id, status: UNSENT }, data });
      return res.count === 0 ? null : tx.announcement.findFirst({ where: { id } });
    });
  }

  /** Delete a draft or scheduled announcement (it reached nobody). True when one was deleted. */
  deleteUnsent(id: string): Promise<boolean> {
    return this.run(
      async (tx) => (await tx.announcement.deleteMany({ where: { id, status: UNSENT } })).count > 0,
    );
  }

  /**
   * Withdraw a sent announcement: it leaves the office's sent list and every reader's messages
   * (their notifications are archived). True when one was withdrawn.
   */
  withdraw(id: string): Promise<boolean> {
    return this.run(async (tx) => {
      const now = new Date();
      const res = await tx.announcement.updateMany({
        where: { id, status: 'SENT' },
        data: { status: 'WITHDRAWN', withdrawnAt: now },
      });
      if (res.count === 0) return false;
      await tx.notification.updateMany({
        where: { announcementId: id, archivedAt: null },
        data: { archivedAt: now, status: 'ARCHIVED' },
      });
      return true;
    });
  }

  /** Archive every notification of a withdrawn announcement (again, after a late fan-out). */
  archiveNotifications(id: string): Promise<unknown> {
    return this.run((tx) =>
      tx.notification.updateMany({
        where: { announcementId: id, archivedAt: null },
        data: { archivedAt: new Date(), status: 'ARCHIVED' },
      }),
    );
  }

  /**
   * The once-a-minute check: mark due scheduled announcements of active schools as sent, oldest
   * first, at most `limit`, and return them so their readers can be told. The conditional update
   * (FOR UPDATE SKIP LOCKED) decides which API copy tells the phones, so each goes out once.
   */
  releaseDueShared(limit: number): Promise<ReleasedAnnouncement[]> {
    return withPlatform(
      this.prisma,
      (tx) =>
        tx.$queryRaw<ReleasedAnnouncement[]>`
        UPDATE "Announcement" SET "status" = 'SENT', "sentAt" = now(), "updatedAt" = now()
        WHERE "id" IN (
          SELECT a."id" FROM "Announcement" a
          JOIN "Tenant" t ON t."id" = a."tenantId"
          WHERE a."status" = 'SCHEDULED' AND a."publishAt" <= now() AND t."status" = 'ACTIVE'
          ORDER BY a."publishAt" ASC
          LIMIT ${limit}
          FOR UPDATE OF a SKIP LOCKED)
        RETURNING "id", "tenantId"`,
    );
  }

  /** {@link releaseDueShared} for one school with its own database. */
  async releaseDueForTenant(tenantId: string, limit: number): Promise<ReleasedAnnouncement[]> {
    const active = await withPlatform(this.prisma, (tx) =>
      tx.tenant.findFirst({ where: { id: tenantId, status: 'ACTIVE' }, select: { id: true } }),
    );
    if (!active) return [];
    return withTenant(
      this.connections.clientFor(tenantId),
      tenantId,
      (tx: TxClient) =>
        tx.$queryRaw<ReleasedAnnouncement[]>`
        UPDATE "Announcement" SET "status" = 'SENT', "sentAt" = now(), "updatedAt" = now()
        WHERE "id" IN (
          SELECT "id" FROM "Announcement"
          WHERE "tenantId" = ${tenantId}::uuid AND "status" = 'SCHEDULED' AND "publishAt" <= now()
          ORDER BY "publishAt" ASC
          LIMIT ${limit}
          FOR UPDATE SKIP LOCKED)
        RETURNING "id", "tenantId"`,
    );
  }
}
