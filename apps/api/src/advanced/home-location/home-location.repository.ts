import { Injectable } from '@nestjs/common';
import type { HomeLocationSource, Prisma } from '@prisma/client';
import { TenantRepository } from '../../common/tenant.repository';
import { TenantContextStore } from '../../prisma/tenant-context';

const HOME_SELECT = {
  id: true,
  studentId: true,
  lat: true,
  lng: true,
  anchorLat: true,
  anchorLng: true,
  confirmedAt: true,
  source: true,
  parentChangedAt: true,
  updatedAt: true,
} satisfies Prisma.StudentHomeLocationSelect;

export type HomeRow = Prisma.StudentHomeLocationGetPayload<{ select: typeof HOME_SELECT }>;

/**
 * Where children live. Coordinates are never written to the audit log (only who changed it and
 * how), so the log does not become a second copy of families' addresses.
 */
@Injectable()
export class HomeLocationRepository extends TenantRepository {
  studentExists(studentId: string): Promise<boolean> {
    return this.run(async (tx) =>
      Boolean(
        await tx.student.findFirst({
          where: { id: studentId, deletedAt: null },
          select: { id: true },
        }),
      ),
    );
  }

  find(studentId: string): Promise<HomeRow | null> {
    return this.run((tx) =>
      tx.studentHomeLocation.findFirst({ where: { studentId }, select: HOME_SELECT }),
    );
  }

  /** The office saves the home: it becomes the point a parent may move it around (2 km). */
  saveByOffice(studentId: string, lat: number, lng: number): Promise<HomeRow> {
    return this.save(studentId, 'OFFICE', {
      lat,
      lng,
      anchorLat: lat,
      anchorLng: lng,
      confirmedAt: new Date(),
      parentChangedAt: null,
    });
  }

  /** A parent's point: `confirmed` false keeps it from drivers until the office confirms it. */
  saveByParent(studentId: string, lat: number, lng: number, confirmed: boolean): Promise<HomeRow> {
    const now = new Date();
    return this.save(studentId, 'PARENT', {
      lat,
      lng,
      parentChangedAt: now,
      ...(confirmed ? { confirmedAt: now } : { confirmedAt: null }),
    });
  }

  private save(
    studentId: string,
    source: HomeLocationSource,
    data: {
      lat: number;
      lng: number;
      anchorLat?: number;
      anchorLng?: number;
      confirmedAt: Date | null;
      parentChangedAt: Date | null;
    },
  ): Promise<HomeRow> {
    return this.run(async (tx, tenantId) => {
      const updatedByUserId = TenantContextStore.get()?.actorUserId ?? null;
      const row = await tx.studentHomeLocation.upsert({
        where: { tenantId_studentId: { tenantId, studentId } },
        create: { tenantId, studentId, source, updatedByUserId, ...data },
        update: { source, updatedByUserId, ...data },
        select: HOME_SELECT,
      });
      await this.writeAudit(tx, tenantId, {
        action: source === 'OFFICE' ? 'student.home.save' : 'student.home.parent_save',
        entityType: 'StudentHomeLocation',
        entityId: row.id,
        metadata: { studentId, confirmed: row.confirmedAt !== null },
      });
      return row;
    });
  }

  /**
   * The office has looked at a parent's change. A point still waiting is confirmed and becomes
   * the office's point; a change within 2 km keeps the office's original point as the limit.
   */
  confirm(studentId: string): Promise<HomeRow | null> {
    return this.run(async (tx, tenantId) => {
      const row = await tx.studentHomeLocation.findFirst({ where: { studentId } });
      if (!row) return null;
      const pending = row.confirmedAt === null;
      const saved = await tx.studentHomeLocation.update({
        where: { id: row.id },
        data: {
          parentChangedAt: null,
          ...(pending ? { confirmedAt: new Date(), anchorLat: row.lat, anchorLng: row.lng } : {}),
        },
        select: HOME_SELECT,
      });
      await this.writeAudit(tx, tenantId, {
        action: 'student.home.confirm',
        entityType: 'StudentHomeLocation',
        entityId: row.id,
        metadata: { studentId, wasWaiting: pending },
      });
      return saved;
    });
  }

  remove(studentId: string): Promise<boolean> {
    return this.run(async (tx, tenantId) => {
      const { count } = await tx.studentHomeLocation.deleteMany({ where: { studentId } });
      if (count > 0) {
        await this.writeAudit(tx, tenantId, {
          action: 'student.home.delete',
          entityType: 'StudentHomeLocation',
          metadata: { studentId },
        });
      }
      return count > 0;
    });
  }

  /** Homes the office should look at: sent or moved by a parent, newest first. */
  toReview() {
    return this.run((tx) =>
      tx.studentHomeLocation.findMany({
        where: {
          parentChangedAt: { not: null },
          student: { deletedAt: null },
        },
        orderBy: { parentChangedAt: 'desc' },
        take: 200,
        select: {
          ...HOME_SELECT,
          student: {
            select: {
              firstNameEn: true,
              lastNameEn: true,
              firstNameAr: true,
              lastNameAr: true,
              studentNumber: true,
            },
          },
        },
      }),
    );
  }
}
