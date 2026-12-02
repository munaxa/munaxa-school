import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import type { AttendanceStatus, StudentAttendance } from '@prisma/client';
import { StudentAttendanceRepository, type UpsertMark } from './student-attendance.repository';
import { SchedulingService } from '../../scheduling/scheduling.service';
import { TenantContextStore } from '../../prisma/tenant-context';
import type { BulkMarkDto, QrMarkDto } from './student-attendance.dto';
import { TeacherScopeService } from '../../teacher-portal/scope/teacher-scope.service';
import { NotificationEventBus } from '../../communication/engine/notification-event-bus';
import { NotificationEventType } from '../../communication/engine/notification-events';

export interface AttendanceSummary {
  date: string;
  classNumber: number;
  counts: Record<AttendanceStatus, number>;
  total: number;
}

@Injectable()
export class StudentAttendanceService {
  private readonly logger = new Logger(StudentAttendanceService.name);

  constructor(
    private readonly repo: StudentAttendanceRepository,
    private readonly scheduling: SchedulingService,
    private readonly teacherScope: TeacherScopeService,
    private readonly bus: NotificationEventBus,
  ) {}

  /**
   * The class attendance is currently being taken for — resolved from the published timetable, not
   * asked of the marker. Returns the live current/next class (subject, teacher, class number).
   */
  async currentClass(sectionId: string) {
    await this.teacherScope.assertSection(sectionId);
    return this.scheduling.getCurrentSectionClass(sectionId);
  }

  /** Idempotent bulk marking — the target for online marking and offline-queue sync. */
  async bulkMark(dto: BulkMarkDto): Promise<{ marked: number; parentsNotified: number }> {
    if (!(await this.repo.sectionExists(dto.sectionId))) {
      throw new BadRequestException('Section not found in this tenant');
    }
    // Teachers mark only their own classes, and only students in that class (M-8).
    await this.teacherScope.assertStudents(
      dto.records.map((r) => r.studentId),
      dto.sectionId,
    );
    await this.teacherScope.assertSection(dto.sectionId);
    const date = toDate(dto.date);
    const classNumber = dto.classNumber ?? 0;
    const markedById = TenantContextStore.get()?.actorUserId ?? null;

    const marks: UpsertMark[] = dto.records.map((record) => ({
      studentId: record.studentId,
      sectionId: dto.sectionId,
      date,
      classNumber,
      status: record.status,
      method: record.method ?? 'MANUAL',
      note: record.note ?? null,
      clientRef: record.clientRef ?? null,
      markedById,
    }));
    const result = await this.repo.upsertMany(marks);
    const absent = marks.filter((m) => m.status === 'ABSENT').map((m) => m.studentId);
    const parentsNotified = await this.alertParents(absent, dto.sectionId, date, classNumber);
    return { marked: result.length, parentsNotified };
  }

  /** QR attendance: resolve the student by QR code and mark them (default PRESENT). */
  async markByQr(dto: QrMarkDto): Promise<StudentAttendance> {
    const student = await this.repo.findStudentByQr(dto.qrCode);
    if (!student) throw new NotFoundException('No student matches this QR code');
    if (!student.sectionId) {
      throw new BadRequestException('Student is not assigned to a section');
    }
    await this.teacherScope.assertSection(student.sectionId);
    const mark = await this.repo.upsert({
      studentId: student.id,
      sectionId: student.sectionId,
      date: dto.date ? toDate(dto.date) : toDate(new Date().toISOString()),
      classNumber: dto.classNumber ?? 0,
      status: dto.status ?? 'PRESENT',
      method: 'QR',
      note: null,
      clientRef: null,
      markedById: TenantContextStore.get()?.actorUserId ?? null,
    });
    if (mark.status === 'ABSENT') {
      await this.alertParents([mark.studentId], mark.sectionId, mark.date, mark.classNumber);
    }
    return mark;
  }

  /**
   * The absence alert: parents of each student marked absent get one bilingual notification for
   * the day (in the parent app and their usual channels). Only for today in the school's own
   * timezone, so back-filling or correcting past days never sends stale alerts. A failed delivery
   * never fails the attendance save (the marks are already stored); the claim is kept so the
   * parents are never told twice. Returns how many parent accounts were notified.
   */
  private async alertParents(
    studentIds: string[],
    sectionId: string,
    date: Date,
    classNumber: number,
  ): Promise<number> {
    if (studentIds.length === 0) return 0;
    const day = date.toISOString().slice(0, 10);
    let timeZone: string;
    try {
      timeZone = await this.repo.schoolTimezone(sectionId);
    } catch (err) {
      this.logger.warn(`Absence alerts for ${day} skipped: ${(err as Error).message}`);
      return 0;
    }
    if (day !== schoolToday(timeZone)) return 0;

    let notified = 0;
    for (const studentId of new Set(studentIds)) {
      try {
        const target = await this.repo.absenceAlertTarget(studentId);
        // Withdrawn, graduated or removed students: never message the family. No parent account
        // yet: nothing is claimed, so a mark after a parent is linked can still tell them.
        if (!target || target.parentUserIds.length === 0) continue;
        // Only a student of the marked class (school-wide staff could name any student): never
        // alert a family from a mark filed under another class.
        if (target.sectionId !== sectionId) continue;
        if (!(await this.repo.claimAbsenceNotice(studentId, date, classNumber))) continue;
        // The claim is kept even if delivery fails part-way, so no parent is ever told twice.
        const { recipients } = await this.bus.emit({
          type: NotificationEventType.StudentAbsent,
          recipients: { userIds: target.parentUserIds },
          context: {
            StudentName: target.nameEn,
            StudentNameAr: target.nameAr,
            AttendanceDate: day,
          },
          data: { studentId, date: day },
        });
        if (recipients === 0) {
          // Nobody was reached (the engine logs its own failures): give the claim back so a later
          // absent mark that day can try again.
          await this.repo.releaseAbsenceNotice(studentId, date);
          continue;
        }
        notified += recipients;
      } catch (err) {
        this.logger.warn(
          `Absence alert for student ${studentId} on ${day} failed: ${(err as Error).message}`,
        );
      }
    }
    return notified;
  }

  async listForSection(
    sectionId: string,
    date: string,
    classNumber?: number,
  ): Promise<StudentAttendance[]> {
    await this.teacherScope.assertSection(sectionId);
    return this.repo.findForSectionDate(sectionId, toDate(date), classNumber);
  }

  async studentHistory(
    studentId: string,
    from?: string,
    to?: string,
  ): Promise<StudentAttendance[]> {
    const student = await this.repo.studentInTenant(studentId);
    if (!student) throw new NotFoundException('Student not found');
    await this.teacherScope.assertStudents([studentId]);
    return this.repo.findForStudent(
      studentId,
      from ? toDate(from) : undefined,
      to ? toDate(to) : undefined,
    );
  }

  async summary(sectionId: string, date: string, classNumber = 0): Promise<AttendanceSummary> {
    await this.teacherScope.assertSection(sectionId);
    const rows = await this.repo.findForSectionDate(sectionId, toDate(date), classNumber);
    const counts: Record<AttendanceStatus, number> = { PRESENT: 0, ABSENT: 0, LATE: 0, EXCUSED: 0 };
    for (const row of rows) {
      counts[row.status] += 1;
    }
    return { date, classNumber, counts, total: rows.length };
  }
}

/** Today's calendar day (YYYY-MM-DD) in the school's timezone. */
function schoolToday(timeZone: string, now = new Date()): string {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone }).format(now);
  } catch {
    return now.toISOString().slice(0, 10);
  }
}

function toDate(iso: string): Date {
  const d = new Date(iso);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}
