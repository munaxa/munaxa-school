import { Injectable } from '@nestjs/common';
import type {
  AbsenceAlertState,
  AttendanceStatus,
  Student,
  StudentAttendance,
} from '@prisma/client';
import { Permission } from '@school/domain';
import { TenantRepository, lockScope } from '../../common/tenant.repository';
import { withPlatform, withTenant, type TxClient } from '../../prisma/tenant.helpers';

/** An alert still in play for its day: at most one per student and day. */
const OPEN_STATES: AbsenceAlertState[] = ['WAITING', 'HELD_BUS', 'SENT'];

/** A waiting alert whose wait is over. */
export interface DueAbsenceAlert {
  id: string;
  tenantId: string;
  studentId: string;
  sectionId: string;
  date: Date;
}

/** A held alert as the office sees it. */
export interface HeldAbsenceAlert {
  id: string;
  studentId: string;
  nameEn: string;
  nameAr: string;
  classEn: string;
  classAr: string;
  classNumber: number;
  heldAt: string | null;
}

function isoDay(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function alertLock(studentId: string, date: Date): string {
  return `absence-alert:${studentId}:${isoDay(date)}`;
}

/**
 * Did the driver have the student on the bus this morning? Only the two morning bus-list events
 * count (got on, or got off at school); any other kind of row, such as "not here at the stop",
 * does not. "This morning" is the alert's day in the school's own timezone.
 */
async function onBusThisMorning(
  tx: TxClient,
  studentId: string,
  date: Date,
  timeZone: string,
): Promise<boolean> {
  const dayMs = 24 * 60 * 60 * 1000;
  const events = await tx.busAttendanceEvent.findMany({
    where: {
      studentId,
      eventType: { in: ['BOARD_AM', 'ARRIVE_SCHOOL'] },
      occurredAt: {
        gte: new Date(date.getTime() - dayMs),
        lt: new Date(date.getTime() + 2 * dayMs),
      },
    },
    select: { occurredAt: true },
  });
  const day = isoDay(date);
  return events.some((e) => localDay(e.occurredAt, timeZone) === day);
}

function localDay(at: Date, timeZone: string): string {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone }).format(at);
  } catch {
    return at.toISOString().slice(0, 10);
  }
}

export interface UpsertMark {
  studentId: string;
  sectionId: string;
  date: Date;
  classNumber: number;
  status: AttendanceStatus;
  method: 'MANUAL' | 'QR';
  note: string | null;
  clientRef: string | null;
  markedById: string | null;
}

/** What an absence alert needs about one student: their names and who to tell. */
export interface AbsenceAlertTarget {
  nameEn: string;
  nameAr: string;
  /** The student's class (the deprecated shim attendance still reads). */
  sectionId: string | null;
  parentUserIds: string[];
}

@Injectable()
export class StudentAttendanceRepository extends TenantRepository {
  /** Idempotent upsert on (tenantId, studentId, date, classNumber). */
  upsert(mark: UpsertMark): Promise<StudentAttendance> {
    return this.run((tx, tenantId) =>
      tx.studentAttendance.upsert({
        where: {
          tenantId_studentId_date_classNumber: {
            tenantId,
            studentId: mark.studentId,
            date: mark.date,
            classNumber: mark.classNumber,
          },
        },
        update: {
          status: mark.status,
          method: mark.method,
          note: mark.note,
          markedById: mark.markedById,
          clientRef: mark.clientRef,
        },
        create: { ...mark, tenantId },
      }),
    );
  }

  /** Upsert many in a single transaction (the bulk/offline-sync path). */
  upsertMany(marks: UpsertMark[]): Promise<StudentAttendance[]> {
    return this.run((tx, tenantId) =>
      Promise.all(
        marks.map((mark) =>
          tx.studentAttendance.upsert({
            where: {
              tenantId_studentId_date_classNumber: {
                tenantId,
                studentId: mark.studentId,
                date: mark.date,
                classNumber: mark.classNumber,
              },
            },
            update: {
              status: mark.status,
              method: mark.method,
              note: mark.note,
              markedById: mark.markedById,
              clientRef: mark.clientRef,
            },
            create: { ...mark, tenantId },
          }),
        ),
      ),
    );
  }

  findForSectionDate(
    sectionId: string,
    date: Date,
    classNumber?: number,
  ): Promise<StudentAttendance[]> {
    return this.run((tx) =>
      tx.studentAttendance.findMany({
        where: { sectionId, date, ...(classNumber !== undefined ? { classNumber } : {}) },
        orderBy: { recordedAt: 'asc' },
      }),
    );
  }

  findForStudent(studentId: string, from?: Date, to?: Date): Promise<StudentAttendance[]> {
    return this.run((tx) =>
      tx.studentAttendance.findMany({
        where: {
          studentId,
          ...(from || to
            ? { date: { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } }
            : {}),
        },
        orderBy: { date: 'desc' },
      }),
    );
  }

  // ----- Absence alert to parents -------------------------------------------
  //
  // Each alert is a StudentAbsenceAlert row. Every step for one student and day runs under the same
  // advisory lock, so a save, a correction, the due check and the office never race each other.

  /**
   * An absent mark today: open the day's alert, to be sent at `dueAt` unless it is fixed first.
   * Returns false when an alert for the day is already open (waiting, held or sent): one per day.
   * A cancelled, corrected or dismissed alert does not count, so a real absence later the same day
   * (after a fixed mistake) still tells the parents.
   */
  raiseAbsenceAlert(alert: {
    studentId: string;
    sectionId: string;
    date: Date;
    classNumber: number;
    dueAt: Date;
  }): Promise<boolean> {
    return this.runSerialized(alertLock(alert.studentId, alert.date), async (tx, tenantId) => {
      // A held alert the office closed also blocks the day, so the office is not asked again every
      // lesson; a present or late mark later lifts it (see correctAbsenceAlert).
      const open = await tx.studentAbsenceAlert.count({
        where: {
          studentId: alert.studentId,
          date: alert.date,
          state: { in: [...OPEN_STATES, 'DISMISSED'] },
        },
      });
      if (open > 0) return false;
      await tx.studentAbsenceAlert.create({ data: { ...alert, tenantId } });
      return true;
    });
  }

  /**
   * A present, late or excused mark: when the student has no absent mark left that day, the open
   * alert is wrong. One not sent yet (waiting or held) is cancelled. One already sent becomes
   * CORRECTED when the student is present or late, and its id is returned so the parents can be
   * told the child is at school. Excused stays an absence, so the parents' alert stands.
   */
  correctAbsenceAlert(
    studentId: string,
    date: Date,
    status: AttendanceStatus,
  ): Promise<{ correctedAlertId: string | null; cancelled: boolean }> {
    return this.runSerialized(alertLock(studentId, date), async (tx) => {
      const none = { correctedAlertId: null, cancelled: false };
      const absent = await tx.studentAttendance.count({
        where: { studentId, date, status: 'ABSENT' },
      });
      if (absent > 0) return none;
      if (status === 'PRESENT' || status === 'LATE') {
        // The child is there: a closed held alert no longer blocks a real one later that day.
        await tx.studentAbsenceAlert.updateMany({
          where: { studentId, date, state: 'DISMISSED' },
          data: { state: 'CANCELLED' },
        });
      }
      const open = await tx.studentAbsenceAlert.findFirst({
        where: { studentId, date, state: { in: OPEN_STATES } },
        select: { id: true, state: true },
      });
      if (!open) return none;
      const now = new Date();
      if (open.state !== 'SENT') {
        await tx.studentAbsenceAlert.update({
          where: { id: open.id },
          data: { state: 'CANCELLED', closedAt: now },
        });
        return { correctedAlertId: null, cancelled: true };
      }
      if (status !== 'PRESENT' && status !== 'LATE') return none;
      await tx.studentAbsenceAlert.update({
        where: { id: open.id },
        data: { state: 'CORRECTED', correctedAt: now },
      });
      return { correctedAlertId: open.id, cancelled: false };
    });
  }

  /**
   * Decide a waiting alert whose wait is over, reading the marks and the bus list as they are now
   * (the driver's Undo removes a bus row). `today` is the school's own day: an alert left over from
   * an earlier day (the API was off) is dropped, never sent late. Returns what to do next:
   * `send` (now SENT: tell the parents), `held` (now HELD_BUS: ask the office), or `none`.
   */
  decideDueAbsenceAlert(
    alert: { id: string; studentId: string; date: Date },
    today: string,
    timeZone: string,
  ): Promise<'send' | 'held' | 'none'> {
    return this.runSerialized(alertLock(alert.studentId, alert.date), async (tx) => {
      const row = await tx.studentAbsenceAlert.findFirst({
        where: { id: alert.id, state: 'WAITING' },
        select: { id: true },
      });
      if (!row) return 'none';
      const now = new Date();
      const cancel = async () => {
        await tx.studentAbsenceAlert.update({
          where: { id: alert.id },
          data: { state: 'CANCELLED', closedAt: now },
        });
        return 'none' as const;
      };
      if (isoDay(alert.date) !== today) return cancel();
      const absent = await tx.studentAttendance.count({
        where: { studentId: alert.studentId, date: alert.date, status: 'ABSENT' },
      });
      if (absent === 0) return cancel();
      if (await onBusThisMorning(tx, alert.studentId, alert.date, timeZone)) {
        await tx.studentAbsenceAlert.update({
          where: { id: alert.id },
          data: { state: 'HELD_BUS', heldAt: now },
        });
        return 'held';
      }
      await tx.studentAbsenceAlert.update({
        where: { id: alert.id },
        data: { state: 'SENT', sentAt: now },
      });
      return 'send';
    });
  }

  /**
   * Waiting alerts whose wait is over, in schools that are active, from the shared database. Read
   * only: each one is then decided under its own lock, so several API copies never send twice.
   */
  dueAbsenceAlertsShared(limit: number): Promise<DueAbsenceAlert[]> {
    return withPlatform(this.prisma, (tx) =>
      tx.studentAbsenceAlert.findMany({
        where: { state: 'WAITING', dueAt: { lte: new Date() }, tenant: { status: 'ACTIVE' } },
        orderBy: { dueAt: 'asc' },
        take: limit,
        select: { id: true, tenantId: true, studentId: true, sectionId: true, date: true },
      }),
    );
  }

  /** {@link dueAbsenceAlertsShared} for one school with its own database. */
  async dueAbsenceAlertsForTenant(tenantId: string, limit: number): Promise<DueAbsenceAlert[]> {
    const active = await withPlatform(this.prisma, (tx) =>
      tx.tenant.findFirst({ where: { id: tenantId, status: 'ACTIVE' }, select: { id: true } }),
    );
    if (!active) return [];
    return withTenant(this.connections.clientFor(tenantId), tenantId, (tx: TxClient) =>
      tx.studentAbsenceAlert.findMany({
        where: { tenantId, state: 'WAITING', dueAt: { lte: new Date() } },
        orderBy: { dueAt: 'asc' },
        take: limit,
        select: { id: true, tenantId: true, studentId: true, sectionId: true, date: true },
      }),
    );
  }

  /** Give an alert back when nobody could be reached, so a later absent mark can try again. */
  dropAbsenceAlert(alertId: string): Promise<void> {
    return this.run(async (tx) => {
      await tx.studentAbsenceAlert.updateMany({
        where: { id: alertId, state: 'SENT' },
        data: { state: 'CANCELLED', closedAt: new Date() },
      });
    });
  }

  /**
   * The office's answer to a held alert: `send` tells the parents now (SENT), `dismiss` closes it
   * without telling them (DISMISSED). Returns the alert when it was still held, else null.
   */
  resolveHeldAbsenceAlert(
    alertId: string,
    action: 'send' | 'dismiss',
    userId: string | null,
  ): Promise<{ id: string; studentId: string; sectionId: string; date: Date } | null> {
    return this.run(async (tx, tenantId) => {
      const found = await tx.studentAbsenceAlert.findFirst({
        where: { id: alertId },
        select: { studentId: true, date: true },
      });
      if (!found) return null;
      await lockScope(tx, alertLock(found.studentId, found.date), tenantId);
      const alert = await tx.studentAbsenceAlert.findFirst({
        where: { id: alertId, state: 'HELD_BUS' },
        select: { id: true, studentId: true, sectionId: true, date: true },
      });
      if (!alert) return null;
      const now = new Date();
      await tx.studentAbsenceAlert.update({
        where: { id: alertId },
        data:
          action === 'send'
            ? { state: 'SENT', sentAt: now, closedAt: now, closedById: userId }
            : { state: 'DISMISSED', closedAt: now, closedById: userId },
      });
      return alert;
    });
  }

  /** The held alerts of one school day, for the office to check (oldest first). */
  heldAbsenceAlerts(date: Date): Promise<HeldAbsenceAlert[]> {
    return this.run(async (tx) => {
      const rows = await tx.studentAbsenceAlert.findMany({
        where: { date, state: 'HELD_BUS' },
        orderBy: { heldAt: 'asc' },
        select: {
          id: true,
          studentId: true,
          sectionId: true,
          classNumber: true,
          heldAt: true,
          student: {
            select: { firstNameEn: true, lastNameEn: true, firstNameAr: true, lastNameAr: true },
          },
        },
      });
      const sections = await tx.section.findMany({
        where: { id: { in: [...new Set(rows.map((r) => r.sectionId))] } },
        select: { id: true, name: true, grade: { select: { nameEn: true, nameAr: true } } },
      });
      const byId = new Map(sections.map((s) => [s.id, s]));
      return rows.map((r) => {
        const section = byId.get(r.sectionId);
        return {
          id: r.id,
          studentId: r.studentId,
          nameEn: `${r.student.firstNameEn} ${r.student.lastNameEn}`.trim(),
          nameAr: `${r.student.firstNameAr} ${r.student.lastNameAr}`.trim(),
          classEn: section ? `${section.grade.nameEn} ${section.name}` : '',
          classAr: section ? `${section.grade.nameAr} ${section.name}` : '',
          classNumber: r.classNumber,
          heldAt: r.heldAt?.toISOString() ?? null,
        };
      });
    });
  }

  /**
   * Who checks a held alert: active staff whose role may set up attendance (school admin,
   * principal, vice principal, or a custom role given that right).
   */
  officeUserIds(): Promise<string[]> {
    return this.run(async (tx) => {
      const users = await tx.user.findMany({
        where: {
          status: 'ACTIVE',
          deletedAt: null,
          userRoles: {
            some: {
              role: {
                rolePermissions: { some: { permission: { key: Permission.ATTENDANCE_CONFIGURE } } },
              },
            },
          },
        },
        select: { id: true },
        take: 50,
      });
      return users.map((u) => u.id);
    });
  }

  /**
   * The student (enrolled, not removed) and the signed-in parent accounts to tell: only current
   * guardians with an active account. Null when the student is not an active student.
   */
  absenceAlertTarget(studentId: string): Promise<AbsenceAlertTarget | null> {
    return this.run(async (tx) => {
      const student = await tx.student.findFirst({
        where: { id: studentId, deletedAt: null, status: 'ACTIVE' },
        select: {
          firstNameEn: true,
          lastNameEn: true,
          firstNameAr: true,
          lastNameAr: true,
          sectionId: true,
        },
      });
      if (!student) return null;
      const links = await tx.parentStudent.findMany({
        where: { studentId, parent: { deletedAt: null, user: { status: 'ACTIVE' } } },
        select: { parent: { select: { userId: true } } },
      });
      return {
        nameEn: `${student.firstNameEn} ${student.lastNameEn}`.trim(),
        nameAr: `${student.firstNameAr} ${student.lastNameAr}`.trim(),
        sectionId: student.sectionId,
        parentUserIds: [
          ...new Set(links.map((l) => l.parent.userId).filter((id): id is string => Boolean(id))),
        ],
      };
    });
  }

  /** The school's IANA timezone for a section (an absence is "today" in the school's own day). */
  schoolTimezone(sectionId: string): Promise<string> {
    return this.run(async (tx) => {
      const section = await tx.section.findFirst({
        where: { id: sectionId },
        select: {
          grade: { select: { campus: { select: { school: { select: { timezone: true } } } } } },
        },
      });
      return section?.grade.campus.school.timezone ?? 'Asia/Amman';
    });
  }

  /** The school's IANA timezone for the current tenant (its first school). */
  tenantTimezone(): Promise<string> {
    return this.run(async (tx) => {
      const school = await tx.school.findFirst({
        orderBy: { createdAt: 'asc' },
        select: { timezone: true },
      });
      return school?.timezone ?? 'Asia/Amman';
    });
  }

  findStudentByQr(qrCode: string): Promise<Student | null> {
    return this.run((tx) => tx.student.findFirst({ where: { qrCode, deletedAt: null } }));
  }

  studentInTenant(studentId: string): Promise<Student | null> {
    return this.run((tx) => tx.student.findFirst({ where: { id: studentId, deletedAt: null } }));
  }

  sectionExists(sectionId: string): Promise<boolean> {
    return this.run(
      async (tx) => (await tx.section.findFirst({ where: { id: sectionId } })) !== null,
    );
  }
}
