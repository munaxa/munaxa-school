import { Injectable } from '@nestjs/common';
import type { AttendanceStatus, Student, StudentAttendance } from '@prisma/client';
import { TenantRepository } from '../../common/tenant.repository';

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

  /**
   * Claim the day's one absence alert for a student. Returns true only for the caller that stamps
   * `parentNotifiedAt` on an ABSENT mark of that day while no other mark of the day carries it.
   * Serialized per student and day, so two saves at once (or two class periods) never both win.
   */
  claimAbsenceNotice(studentId: string, date: Date, classNumber: number): Promise<boolean> {
    const day = date.toISOString().slice(0, 10);
    return this.runSerialized(`absence-alert:${studentId}:${day}`, async (tx) => {
      const already = await tx.studentAttendance.count({
        where: { studentId, date, parentNotifiedAt: { not: null } },
      });
      if (already > 0) return false;
      const { count } = await tx.studentAttendance.updateMany({
        where: { studentId, date, classNumber, status: 'ABSENT', parentNotifiedAt: null },
        data: { parentNotifiedAt: new Date() },
      });
      return count === 1;
    });
  }

  /** Give the day's claim back when nobody was reached, so a later absent mark can try again. */
  releaseAbsenceNotice(studentId: string, date: Date): Promise<void> {
    return this.run(async (tx) => {
      await tx.studentAttendance.updateMany({
        where: { studentId, date, parentNotifiedAt: { not: null } },
        data: { parentNotifiedAt: null },
      });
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
