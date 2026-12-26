import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import type { AttendanceStatus } from '@prisma/client';
import {
  StudentAttendanceRepository,
  type DueAbsenceAlert,
  type HeldAbsenceAlert,
} from './student-attendance.repository';
import { NotificationEventBus } from '../../communication/engine/notification-event-bus';
import { NotificationEventType } from '../../communication/engine/notification-events';
import { TenantContextStore } from '../../prisma/tenant-context';

/** How long a parent's absence alert waits, so a mistake or a late student can be fixed first. */
export const ABSENCE_ALERT_WAIT_MS = 10 * 60 * 1000;

/** One saved mark, as the absence alert needs it. */
export interface SavedMark {
  studentId: string;
  sectionId: string;
  date: Date;
  classNumber: number;
  status: AttendanceStatus;
}

/**
 * The absence alert to parents (owner, 26 Dec 2026), made safe against mistakes:
 *
 * 1. An absent mark for today opens an alert that waits {@link ABSENCE_ALERT_WAIT_MS}.
 * 2. If the mark is fixed in that time (present, late or excused), nothing is sent.
 * 3. When the wait is over and the driver's bus list has the student on the bus this morning, the
 *    parents are not told yet: the office is asked to check, because the child could really be
 *    missing. The office then sends the alert or closes it.
 * 4. If the alert was already sent and the mark is fixed to present or late, the parents are told
 *    "your child is at school".
 * 5. A fixed alert does not use up the day: a new absent mark later that day starts a new alert.
 *    A held alert the office closed does block the day (no new question every lesson) until the
 *    child is marked present or late.
 *
 * Known small window, accepted: a fix saved while the absence alert is still being delivered can
 * reach the parents' phones first.
 *
 * Only today's marks (in the school's own timezone) raise alerts, so back-filling or correcting
 * past days never messages anyone. A failed delivery never fails the attendance save.
 */
@Injectable()
export class AbsenceAlertService {
  private readonly logger = new Logger(AbsenceAlertService.name);

  constructor(
    private readonly repo: StudentAttendanceRepository,
    private readonly bus: NotificationEventBus,
  ) {}

  /**
   * After marks are saved: absent marks open (or keep) the day's alert; other marks may cancel or
   * correct it. Returns how many alerts are now waiting and how many families were told the child
   * is at school.
   */
  async afterMarks(
    marks: SavedMark[],
  ): Promise<{ alertsWaiting: number; parentsToldAtSchool: number }> {
    const result = { alertsWaiting: 0, parentsToldAtSchool: 0 };
    if (marks.length === 0) return result;
    const timeZones = new Map<string, string | null>();
    const timeZoneOf = async (sectionId: string): Promise<string | null> => {
      if (!timeZones.has(sectionId)) {
        try {
          timeZones.set(sectionId, await this.repo.schoolTimezone(sectionId));
        } catch (err) {
          this.logger.warn(`Absence alerts skipped: ${(err as Error).message}`);
          timeZones.set(sectionId, null);
        }
      }
      return timeZones.get(sectionId) ?? null;
    };

    // One decision per student: the last mark given for them in this save.
    const byStudent = new Map<string, SavedMark>();
    for (const mark of marks) byStudent.set(mark.studentId, mark);

    for (const mark of byStudent.values()) {
      const day = isoDay(mark.date);
      try {
        const timeZone = await timeZoneOf(mark.sectionId);
        if (!timeZone || day !== schoolToday(timeZone)) continue;
        if (mark.status === 'ABSENT') {
          const target = await this.repo.absenceAlertTarget(mark.studentId);
          // Withdrawn, graduated or removed students: never message the family. Only a student of
          // the marked class: never alert a family from a mark filed under another class.
          if (!target || target.sectionId !== mark.sectionId) continue;
          // No parent account yet: nothing is opened, so a mark after a parent is linked can still
          // tell them.
          if (target.parentUserIds.length === 0) continue;
          const opened = await this.repo.raiseAbsenceAlert({
            studentId: mark.studentId,
            sectionId: mark.sectionId,
            date: mark.date,
            classNumber: mark.classNumber,
            dueAt: new Date(Date.now() + ABSENCE_ALERT_WAIT_MS),
          });
          if (opened) result.alertsWaiting += 1;
          continue;
        }
        const { correctedAlertId } = await this.repo.correctAbsenceAlert(
          mark.studentId,
          mark.date,
          mark.status,
        );
        if (correctedAlertId) {
          result.parentsToldAtSchool += await this.tellAtSchool(mark.studentId, day);
        }
      } catch (err) {
        this.logger.warn(
          `Absence alert for student ${mark.studentId} on ${day} failed: ${(err as Error).message}`,
        );
      }
    }
    return result;
  }

  /**
   * Decide one waiting alert whose wait is over (called by the once-a-minute check, inside the
   * alert's school). Returns what happened.
   */
  async processDue(alert: DueAbsenceAlert): Promise<'sent' | 'held' | 'none'> {
    const timeZone = await this.repo.schoolTimezone(alert.sectionId);
    const decision = await this.repo.decideDueAbsenceAlert(alert, schoolToday(timeZone), timeZone);
    const day = isoDay(alert.date);
    if (decision === 'held') {
      if (await this.askOffice(alert.studentId, day, alert.id)) return 'held';
      // Nobody in the office could be told: never leave a possibly missing child unreported. The
      // parents get the alert as before.
      const released = await this.repo.resolveHeldAbsenceAlert(alert.id, 'send', null);
      if (!released) return 'none';
      const told = await this.tellAbsent(alert.studentId, day);
      if (told === 0) await this.repo.dropAbsenceAlert(alert.id);
      return told > 0 ? 'sent' : 'none';
    }
    if (decision === 'send') {
      const told = await this.tellAbsent(alert.studentId, day);
      if (told === 0) await this.repo.dropAbsenceAlert(alert.id);
      return told > 0 ? 'sent' : 'none';
    }
    return 'none';
  }

  /** Today's held alerts for the office to check. */
  async held(): Promise<HeldAbsenceAlert[]> {
    const today = schoolToday(await this.repo.tenantTimezone());
    return this.repo.heldAbsenceAlerts(new Date(`${today}T00:00:00.000Z`));
  }

  /** The office checked a held alert: tell the parents now, or close it without telling them. */
  async resolveHeld(
    alertId: string,
    action: 'send' | 'dismiss',
  ): Promise<{ state: 'SENT' | 'DISMISSED'; parentsNotified: number }> {
    const userId = TenantContextStore.get()?.actorUserId ?? null;
    const alert = await this.repo.resolveHeldAbsenceAlert(alertId, action, userId);
    if (!alert) throw new NotFoundException('This alert is no longer waiting for the office');
    if (action === 'dismiss') return { state: 'DISMISSED', parentsNotified: 0 };
    const parentsNotified = await this.tellAbsent(alert.studentId, isoDay(alert.date));
    // Nobody was reached: give the alert back, so a later fix never sends "at school" for an alert
    // the parents never got, and a later absent mark can try again.
    if (parentsNotified === 0) await this.repo.dropAbsenceAlert(alert.id);
    return { state: 'SENT', parentsNotified };
  }

  // ------------------------------------------------------------------ messages

  /** The absence alert itself, to the student's parents. Returns how many were reached. */
  private async tellAbsent(studentId: string, day: string): Promise<number> {
    const target = await this.repo.absenceAlertTarget(studentId);
    if (!target || target.parentUserIds.length === 0) return 0;
    try {
      const { recipients } = await this.bus.emit({
        type: NotificationEventType.StudentAbsent,
        recipients: { userIds: target.parentUserIds },
        context: { StudentName: target.nameEn, StudentNameAr: target.nameAr, AttendanceDate: day },
        data: { studentId, date: day },
      });
      return recipients;
    } catch (err) {
      this.logger.warn(
        `Absence alert for ${studentId} on ${day} failed: ${(err as Error).message}`,
      );
      return 0;
    }
  }

  /** A sent alert was wrong: tell the parents the child is at school. */
  private async tellAtSchool(studentId: string, day: string): Promise<number> {
    const target = await this.repo.absenceAlertTarget(studentId);
    if (!target || target.parentUserIds.length === 0) return 0;
    try {
      const { recipients } = await this.bus.emit({
        type: NotificationEventType.StudentAtSchool,
        recipients: { userIds: target.parentUserIds },
        context: { StudentName: target.nameEn, StudentNameAr: target.nameAr, AttendanceDate: day },
        data: { studentId, date: day },
      });
      return recipients;
    } catch (err) {
      this.logger.warn(`"At school" for ${studentId} on ${day} failed: ${(err as Error).message}`);
      return 0;
    }
  }

  /**
   * Ask the office to check a student marked absent whom the driver had on the bus. Returns false
   * when nobody in the office could be told.
   */
  private async askOffice(studentId: string, day: string, alertId: string): Promise<boolean> {
    try {
      const [target, office] = await Promise.all([
        this.repo.absenceAlertTarget(studentId),
        this.repo.officeUserIds(),
      ]);
      if (!target || office.length === 0) {
        this.logger.warn(`Held absence alert ${alertId}: no office account to ask`);
        return false;
      }
      const { recipients } = await this.bus.emit({
        type: NotificationEventType.StudentAbsentOnBus,
        recipients: { userIds: office },
        mandatory: true,
        context: { StudentName: target.nameEn, StudentNameAr: target.nameAr, AttendanceDate: day },
        data: { studentId, date: day, absenceAlertId: alertId },
      });
      return recipients > 0;
    } catch (err) {
      this.logger.warn(`Held absence alert ${alertId}: office not told: ${(err as Error).message}`);
      return false;
    }
  }
}

function isoDay(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** Today's calendar day (YYYY-MM-DD) in the school's timezone. */
export function schoolToday(timeZone: string, now = new Date()): string {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone }).format(now);
  } catch {
    return now.toISOString().slice(0, 10);
  }
}
