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
  pendingLat: true,
  pendingLng: true,
  updatedAt: true,
} satisfies Prisma.StudentHomeLocationSelect;

export type HomeRow = Prisma.StudentHomeLocationGetPayload<{ select: typeof HOME_SELECT }>;

/**
 * Why an office decision was not made: the parent sent another change since the one the office
 * looked at (`changed`), or a waiting change was decided without naming it (`unnamed`).
 */
export type DecisionRefused = 'changed' | 'unnamed';

type DecisionRow = {
  id: string;
  parentChangedAt: Date | null;
  pendingLat: number | null;
  pendingLng: number | null;
};

/** The decision names the change the office looked at (security review of school#111, L-1). */
function decisionRefused(
  row: DecisionRow,
  waiting: boolean,
  requestedAt: string | undefined,
): DecisionRefused | null {
  if (requestedAt === undefined) return waiting ? 'unnamed' : null;
  return (row.parentChangedAt?.toISOString() ?? null) === requestedAt ? null : 'changed';
}

/** The row exactly as the office's decision read it: a parent's write since then misses it. */
function unchanged(row: DecisionRow) {
  return {
    id: row.id,
    parentChangedAt: row.parentChangedAt,
    pendingLat: row.pendingLat,
    pendingLng: row.pendingLng,
  };
}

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

  /**
   * The office saves the home: drivers use it at once, it becomes the point a parent may move it
   * around (2 km), and a parent's waiting change is dropped.
   */
  saveByOffice(studentId: string, lat: number, lng: number): Promise<HomeRow> {
    return this.save(studentId, 'OFFICE', {
      lat,
      lng,
      anchorLat: lat,
      anchorLng: lng,
      confirmedAt: new Date(),
      parentChangedAt: null,
      pendingLat: null,
      pendingLng: null,
    });
  }

  /**
   * A parent's first point, while the school has approved none: it waits for the office
   * (`confirmedAt` null keeps it from drivers).
   */
  firstByParent(studentId: string, lat: number, lng: number): Promise<HomeRow> {
    return this.save(studentId, 'PARENT', {
      lat,
      lng,
      confirmedAt: null,
      parentChangedAt: new Date(),
      pendingLat: lat,
      pendingLng: lng,
    });
  }

  /**
   * A parent's change of an approved home: kept apart as waiting; drivers keep the approved place
   * (lat/lng, source and confirmedAt stay as they are) until the office approves it.
   */
  changeByParent(studentId: string, lat: number, lng: number): Promise<HomeRow | null> {
    return this.parentRequest(studentId, { pendingLat: lat, pendingLng: lng }, true);
  }

  /** The parent put the pin back on the approved place: their waiting change is taken back. */
  withdrawByParent(studentId: string): Promise<HomeRow | null> {
    return this.parentRequest(studentId, { pendingLat: null, pendingLng: null }, false);
  }

  private parentRequest(
    studentId: string,
    data: { pendingLat: number | null; pendingLng: number | null },
    pending: boolean,
  ): Promise<HomeRow | null> {
    return this.run(async (tx, tenantId) => {
      const row = await tx.studentHomeLocation.findFirst({
        where: { studentId, confirmedAt: { not: null } },
        select: { id: true },
      });
      if (!row) return null;
      const saved = await tx.studentHomeLocation.update({
        where: { id: row.id },
        data: { ...data, parentChangedAt: pending ? new Date() : null },
        select: HOME_SELECT,
      });
      await this.writeAudit(tx, tenantId, {
        action: pending ? 'student.home.parent_save' : 'student.home.parent_withdraw',
        entityType: 'StudentHomeLocation',
        entityId: row.id,
        metadata: { studentId, confirmed: true, waiting: pending },
      });
      return saved;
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
      pendingLat: number | null;
      pendingLng: number | null;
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
   * The office approves a parent's waiting place: drivers use it from now on, and it becomes the
   * point the 2 km limit counts from. A change from before every change waited (already in use)
   * is only marked as seen.
   */
  confirm(studentId: string, requestedAt?: string): Promise<HomeRow | null | DecisionRefused> {
    return this.run(async (tx, tenantId) => {
      const row = await tx.studentHomeLocation.findFirst({ where: { studentId } });
      if (!row) return null;
      const wasWaiting = row.confirmedAt === null || row.pendingLat !== null;
      const refused = decisionRefused(row, wasWaiting, requestedAt);
      if (refused) return refused;
      const place =
        row.pendingLat !== null && row.pendingLng !== null
          ? { lat: row.pendingLat, lng: row.pendingLng }
          : { lat: row.lat, lng: row.lng };
      // Only if nothing changed since the read above (a parent's newer change is never cleared).
      const { count } = await tx.studentHomeLocation.updateMany({
        where: unchanged(row),
        data: {
          parentChangedAt: null,
          pendingLat: null,
          pendingLng: null,
          ...(wasWaiting
            ? {
                ...place,
                anchorLat: place.lat,
                anchorLng: place.lng,
                confirmedAt: new Date(),
                source: 'PARENT' as const,
                updatedByUserId: TenantContextStore.get()?.actorUserId ?? null,
              }
            : {}),
        },
      });
      if (count === 0) return 'changed';
      const saved = await tx.studentHomeLocation.findFirstOrThrow({
        where: { id: row.id },
        select: HOME_SELECT,
      });
      await this.writeAudit(tx, tenantId, {
        action: 'student.home.confirm',
        entityType: 'StudentHomeLocation',
        entityId: row.id,
        metadata: { studentId, wasWaiting },
      });
      return saved;
    });
  }

  /**
   * The office refuses a parent's waiting place: drivers keep the approved one. A first point
   * (nothing approved yet) is removed. False when nothing was waiting.
   */
  refuse(
    studentId: string,
    requestedAt?: string,
  ): Promise<HomeRow | null | false | DecisionRefused> {
    return this.run(async (tx, tenantId) => {
      const row = await tx.studentHomeLocation.findFirst({ where: { studentId } });
      if (!row || (row.confirmedAt !== null && row.pendingLat === null)) return false;
      const refused = decisionRefused(row, true, requestedAt);
      if (refused) return refused;
      const first = row.confirmedAt === null;
      // Only if nothing changed since the read above (a parent's newer change is never dropped).
      const { count } = first
        ? await tx.studentHomeLocation.deleteMany({ where: unchanged(row) })
        : await tx.studentHomeLocation.updateMany({
            where: unchanged(row),
            data: { parentChangedAt: null, pendingLat: null, pendingLng: null },
          });
      if (count === 0) return 'changed';
      const saved = first
        ? null
        : await tx.studentHomeLocation.findFirstOrThrow({
            where: { id: row.id },
            select: HOME_SELECT,
          });
      await this.writeAudit(tx, tenantId, {
        action: 'student.home.refuse',
        entityType: 'StudentHomeLocation',
        entityId: row.id,
        metadata: { studentId, first },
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

  /** Homes the office should look at: a parent's place waiting, newest first. */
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
