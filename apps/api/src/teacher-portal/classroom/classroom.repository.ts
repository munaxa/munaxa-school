import { Injectable } from '@nestjs/common';
import type { Announcement, Homework, LessonPlan } from '@prisma/client';
import { TenantRepository } from '../../common/tenant.repository';

export interface ClassStats {
  attendanceMarks: number;
  attendancePresent: number;
  gradePercents: number[];
  missingHandIns: number;
}

/** Data access for the teacher's class pages. Every method takes ids already scoped upstream. */
@Injectable()
export class ClassroomRepository extends TenantRepository {
  /** Attendance (last `days`), grades in the given subjects (null = all) and missing hand-ins. */
  stats(sectionId: string, subjects: string[] | null, since: Date): Promise<ClassStats> {
    return this.run(async (tx) => {
      const studentWhere = { sectionId, deletedAt: null, status: 'ACTIVE' as const };
      const [marks, present, grades, missing] = await Promise.all([
        tx.studentAttendance.count({
          where: { sectionId, date: { gte: since }, student: studentWhere },
        }),
        tx.studentAttendance.count({
          where: {
            sectionId,
            date: { gte: since },
            status: { in: ['PRESENT', 'LATE'] },
            student: studentWhere,
          },
        }),
        tx.gradeRecord.findMany({
          where: {
            student: studentWhere,
            // Grades given in this class only; older records without a class count for the
            // pupil's current class.
            OR: [{ sectionId }, { sectionId: null }],
            ...(subjects ? { subject: { in: subjects } } : {}),
          },
          select: { score: true, maxScore: true },
          orderBy: { createdAt: 'desc' },
          take: 5000,
        }),
        tx.homeworkHandIn.count({
          where: {
            status: 'MISSING',
            homework: {
              sectionId,
              deletedAt: null,
              dueDate: { gte: since },
              ...(subjects ? { subject: { in: subjects } } : {}),
            },
          },
        }),
      ]);
      return {
        attendanceMarks: marks,
        attendancePresent: present,
        gradePercents: grades
          .filter((g) => Number(g.maxScore) > 0)
          .map((g) => (Number(g.score) / Number(g.maxScore)) * 100),
        missingHandIns: missing,
      };
    });
  }

  upcomingHomework(sectionId: string, from: Date): Promise<Homework[]> {
    return this.run((tx) =>
      tx.homework.findMany({
        where: { sectionId, deletedAt: null, dueDate: { gte: from } },
        orderBy: [{ dueDate: 'asc' }, { createdAt: 'asc' }],
        take: 5,
      }),
    );
  }

  recentAnnouncements(sectionId: string): Promise<Announcement[]> {
    return this.run((tx) =>
      tx.announcement.findMany({
        where: { sectionId, status: 'SENT' },
        orderBy: { createdAt: 'desc' },
        take: 3,
      }),
    );
  }

  // ----- Lesson plans ----------------------------------------------------------

  lessonPlans(
    createdById: string,
    sectionIds: string[],
    from: Date,
    to: Date,
  ): Promise<LessonPlan[]> {
    if (sectionIds.length === 0) return Promise.resolve([]);
    return this.run((tx) =>
      tx.lessonPlan.findMany({
        where: {
          createdById,
          sectionId: { in: sectionIds },
          deletedAt: null,
          date: { gte: from, lte: to },
        },
        orderBy: [{ date: 'asc' }, { classNumber: 'asc' }, { createdAt: 'asc' }],
        take: 500,
      }),
    );
  }

  findLessonPlan(id: string): Promise<LessonPlan | null> {
    return this.run((tx) => tx.lessonPlan.findFirst({ where: { id, deletedAt: null } }));
  }

  createLessonPlan(data: {
    sectionId: string;
    subject: string;
    date: Date;
    classNumber: number | null;
    title: string;
    objectives: string | null;
    notes: string | null;
    createdById: string;
  }): Promise<LessonPlan> {
    return this.run((tx, tenantId) => tx.lessonPlan.create({ data: { ...data, tenantId } }));
  }

  updateLessonPlan(
    id: string,
    data: {
      date?: Date;
      classNumber?: number | null;
      title?: string;
      objectives?: string | null;
      notes?: string | null;
    },
  ): Promise<LessonPlan> {
    return this.run((tx) => tx.lessonPlan.update({ where: { id }, data }));
  }

  deleteLessonPlan(id: string): Promise<void> {
    return this.run(async (tx) => {
      await tx.lessonPlan.update({ where: { id }, data: { deletedAt: new Date() } });
    });
  }
}
