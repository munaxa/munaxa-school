import { Injectable } from '@nestjs/common';
import type {
  Announcement,
  ExamKind,
  GradeRecord,
  Homework,
  HomeworkHandIn,
  HomeworkHandInStatus,
} from '@prisma/client';
import { TenantRepository } from '../common/tenant.repository';

export interface SemesterRow {
  id: string;
  name: string;
  sequence: number;
  startDate: string;
  endDate: string;
}

export interface TeacherClassRow {
  sectionId: string;
  sectionName: string;
  gradeId: string;
  gradeNameEn: string;
  gradeNameAr: string;
  gradeLevel: number;
  studentCount: number;
}

export interface RosterStudent {
  id: string;
  firstNameEn: string;
  lastNameEn: string;
  firstNameAr: string;
  lastNameAr: string;
  status: string;
  sectionId: string | null;
}

/** Data access for the teacher app. Every method takes the teacher's own ids; scoping is upstream. */
@Injectable()
export class TeacherPortalRepository extends TenantRepository {
  classes(sectionIds: string[]): Promise<TeacherClassRow[]> {
    if (sectionIds.length === 0) return Promise.resolve([]);
    return this.run(async (tx) => {
      const sections = await tx.section.findMany({
        where: { id: { in: sectionIds } },
        include: {
          grade: { select: { id: true, nameEn: true, nameAr: true, level: true } },
          _count: { select: { students: { where: { deletedAt: null } } } },
        },
        orderBy: [{ grade: { level: 'asc' } }, { name: 'asc' }],
      });
      return sections.map((s) => ({
        sectionId: s.id,
        sectionName: s.name,
        gradeId: s.grade.id,
        gradeNameEn: s.grade.nameEn,
        gradeNameAr: s.grade.nameAr,
        gradeLevel: s.grade.level,
        studentCount: s._count.students,
      }));
    });
  }

  roster(sectionId: string): Promise<RosterStudent[]> {
    return this.run((tx) =>
      tx.student.findMany({
        where: { sectionId, deletedAt: null },
        select: {
          id: true,
          firstNameEn: true,
          lastNameEn: true,
          firstNameAr: true,
          lastNameAr: true,
          status: true,
          sectionId: true,
        },
        orderBy: [{ firstNameEn: 'asc' }, { lastNameEn: 'asc' }],
      }),
    );
  }

  // ----- Homework ------------------------------------------------------------

  homework(sectionIds: string[]): Promise<Homework[]> {
    if (sectionIds.length === 0) return Promise.resolve([]);
    return this.run((tx) =>
      tx.homework.findMany({
        where: { sectionId: { in: sectionIds }, deletedAt: null },
        orderBy: [{ dueDate: 'desc' }, { createdAt: 'desc' }],
        take: 300,
      }),
    );
  }

  /** How many students have a hand-in mark, per homework. */
  async markedCounts(homeworkIds: string[]): Promise<Map<string, number>> {
    if (homeworkIds.length === 0) return new Map();
    const rows = await this.run((tx) =>
      tx.homeworkHandIn.groupBy({
        by: ['homeworkId'],
        where: { homeworkId: { in: homeworkIds } },
        _count: { _all: true },
      }),
    );
    return new Map(rows.map((r) => [r.homeworkId, r._count._all]));
  }

  /** Which (section, lesson number) pairs already have attendance on one calendar day. */
  async attendanceTaken(sectionIds: string[], date: string): Promise<Set<string>> {
    if (sectionIds.length === 0) return new Set();
    const rows = await this.run((tx) =>
      tx.studentAttendance.groupBy({
        by: ['sectionId', 'classNumber'],
        where: { sectionId: { in: sectionIds }, date: new Date(`${date}T00:00:00.000Z`) },
      }),
    );
    return new Set(rows.map((r) => `${r.sectionId}:${r.classNumber}`));
  }

  /** Behaviour notes one user recorded for students now in one class, newest first. */
  behaviorNotesBy(recordedById: string, sectionId: string, since: Date) {
    return this.run((tx) =>
      tx.behaviorLog.findMany({
        where: { recordedById, date: { gte: since }, student: { sectionId, deletedAt: null } },
        orderBy: [{ date: 'desc' }, { createdAt: 'desc' }],
        take: 100,
        include: {
          student: {
            select: {
              id: true,
              firstNameEn: true,
              lastNameEn: true,
              firstNameAr: true,
              lastNameAr: true,
            },
          },
        },
      }),
    );
  }

  findHomework(id: string): Promise<Homework | null> {
    return this.run((tx) => tx.homework.findFirst({ where: { id, deletedAt: null } }));
  }

  createHomework(data: {
    sectionId: string;
    subject: string;
    title: string;
    description: string | null;
    dueDate: Date;
    assignedById: string;
  }): Promise<Homework> {
    return this.run((tx, tenantId) => tx.homework.create({ data: { ...data, tenantId } }));
  }

  updateHomework(
    id: string,
    data: { title?: string; description?: string | null; dueDate?: Date },
  ): Promise<Homework> {
    return this.run((tx) => tx.homework.update({ where: { id }, data }));
  }

  deleteHomework(id: string): Promise<void> {
    return this.run(async (tx) => {
      await tx.homework.update({ where: { id }, data: { deletedAt: new Date() } });
    });
  }

  // ----- Homework hand-ins --------------------------------------------------

  handIns(homeworkId: string): Promise<HomeworkHandIn[]> {
    return this.run((tx) => tx.homeworkHandIn.findMany({ where: { homeworkId } }));
  }

  /** Upsert every entry in one transaction (all or nothing). */
  saveHandIns(input: {
    homeworkId: string;
    markedById: string;
    entries: Array<{ studentId: string; status: HomeworkHandInStatus }>;
  }): Promise<number> {
    return this.run(async (tx, tenantId) => {
      for (const e of input.entries) {
        await tx.homeworkHandIn.upsert({
          where: { homeworkId_studentId: { homeworkId: input.homeworkId, studentId: e.studentId } },
          create: {
            tenantId,
            homeworkId: input.homeworkId,
            studentId: e.studentId,
            status: e.status,
            markedById: input.markedById,
          },
          update: { status: e.status, markedById: input.markedById },
        });
      }
      return input.entries.length;
    });
  }

  /**
   * Claim the one parent notification for a missing hand-in. Returns true only for the caller that
   * flipped `parentNotifiedAt`, so two saves at once never message the parents twice.
   */
  claimParentNotice(homeworkId: string, studentId: string): Promise<boolean> {
    return this.run(async (tx) => {
      const { count } = await tx.homeworkHandIn.updateMany({
        where: { homeworkId, studentId, status: 'MISSING', parentNotifiedAt: null },
        data: { parentNotifiedAt: new Date() },
      });
      return count === 1;
    });
  }

  /** The school's IANA timezone for a section (the day a homework is due is the school's day). */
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

  /** Give the claim back when the student has no parent account, so a later save can try again. */
  releaseParentNotice(homeworkId: string, studentId: string): Promise<void> {
    return this.run(async (tx) => {
      await tx.homeworkHandIn.updateMany({
        where: { homeworkId, studentId },
        data: { parentNotifiedAt: null },
      });
    });
  }

  /** Signed-in parent accounts linked to the student (parents without an account are skipped). */
  parentUserIds(studentId: string): Promise<string[]> {
    return this.run(async (tx) => {
      // Only current guardians with an active account (not removed parents, not disabled users).
      const links = await tx.parentStudent.findMany({
        where: {
          studentId,
          parent: { deletedAt: null, user: { status: 'ACTIVE' } },
        },
        select: { parent: { select: { userId: true } } },
      });
      return [
        ...new Set(links.map((l) => l.parent.userId).filter((id): id is string => Boolean(id))),
      ];
    });
  }

  // ----- Grades --------------------------------------------------------------

  /** Grade records of the class's current students (optionally one subject/assessment). */
  classGrades(
    studentIds: string[],
    filter: { subjects?: string[]; assessment?: string; semesterId?: string },
  ): Promise<GradeRecord[]> {
    if (studentIds.length === 0) return Promise.resolve([]);
    return this.run((tx) =>
      tx.gradeRecord.findMany({
        where: {
          studentId: { in: studentIds },
          ...(filter.subjects ? { subject: { in: filter.subjects } } : {}),
          ...(filter.assessment ? { assessment: filter.assessment } : {}),
          ...(filter.semesterId ? { semesterId: filter.semesterId } : {}),
        },
        orderBy: [{ subject: 'asc' }, { assessment: 'asc' }, { createdAt: 'asc' }],
        take: 5000,
      }),
    );
  }

  /** Upsert every entry in one transaction (all or nothing), audited once. */
  saveGrades(input: {
    sectionId: string;
    subject: string;
    assessment: string;
    examKind: ExamKind | null;
    maxScore: number;
    semesterId: string | null;
    weight: number | null;
    gradedById: string;
    entries: Array<{ studentId: string; score: number }>;
  }): Promise<number> {
    return this.run(async (tx, tenantId) => {
      for (const e of input.entries) {
        const existing = await tx.gradeRecord.findFirst({
          where: {
            studentId: e.studentId,
            subject: input.subject,
            assessment: input.assessment,
            semesterId: input.semesterId,
          },
          select: { id: true },
        });
        const data = {
          score: e.score,
          maxScore: input.maxScore,
          examKind: input.examKind,
          weight: input.weight,
          sectionId: input.sectionId,
          gradedById: input.gradedById,
        };
        if (existing) {
          await tx.gradeRecord.update({ where: { id: existing.id }, data });
        } else {
          await tx.gradeRecord.create({
            data: {
              ...data,
              tenantId,
              studentId: e.studentId,
              subject: input.subject,
              assessment: input.assessment,
              semesterId: input.semesterId,
            },
          });
        }
      }
      await this.writeAudit(tx, tenantId, {
        action: 'grades.saved_by_teacher',
        entityType: 'Section',
        entityId: input.sectionId,
        metadata: {
          subject: input.subject,
          assessment: input.assessment,
          examKind: input.examKind,
          count: input.entries.length,
        },
      });
      return input.entries.length;
    });
  }

  /** The semesters of the class's current school year, first to last (dates as YYYY-MM-DD). */
  semestersOfSection(sectionId: string): Promise<SemesterRow[]> {
    return this.run(async (tx) => {
      const section = await tx.section.findFirst({
        where: { id: sectionId },
        select: { grade: { select: { campusId: true } } },
      });
      if (!section) return [];
      const rows = await tx.semester.findMany({
        where: { academicYear: { campusId: section.grade.campusId, status: 'ACTIVE' } },
        select: { id: true, name: true, sequence: true, startDate: true, endDate: true },
        orderBy: { sequence: 'asc' },
      });
      return rows.map((r) => ({
        id: r.id,
        name: r.name,
        sequence: r.sequence,
        startDate: r.startDate.toISOString().slice(0, 10),
        endDate: r.endDate.toISOString().slice(0, 10),
      }));
    });
  }

  // ----- Class messages ------------------------------------------------------

  createClassMessage(data: {
    sectionId: string;
    title: string;
    body: string;
    publishedById: string;
  }): Promise<Announcement> {
    return this.run((tx, tenantId) =>
      tx.announcement.create({
        data: { ...data, tenantId, audience: 'SECTION', status: 'SENT', sentAt: new Date() },
      }),
    );
  }

  sentMessages(publishedById: string, sectionIds: string[]): Promise<Announcement[]> {
    return this.run((tx) =>
      tx.announcement.findMany({
        where: {
          publishedById,
          audience: 'SECTION',
          sectionId: { in: sectionIds },
          status: 'SENT',
        },
        orderBy: { createdAt: 'desc' },
        take: 100,
      }),
    );
  }
}
