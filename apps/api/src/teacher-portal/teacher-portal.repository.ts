import { Injectable } from '@nestjs/common';
import type { Announcement, GradeRecord, Homework } from '@prisma/client';
import { TenantRepository } from '../common/tenant.repository';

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
          count: input.entries.length,
        },
      });
      return input.entries.length;
    });
  }

  semesterExists(id: string): Promise<boolean> {
    return this.run(async (tx) => (await tx.semester.count({ where: { id } })) > 0);
  }

  // ----- Class messages ------------------------------------------------------

  createClassMessage(data: {
    sectionId: string;
    title: string;
    body: string;
    publishedById: string;
  }): Promise<Announcement> {
    return this.run((tx, tenantId) =>
      tx.announcement.create({ data: { ...data, tenantId, audience: 'SECTION' } }),
    );
  }

  sentMessages(publishedById: string, sectionIds: string[]): Promise<Announcement[]> {
    return this.run((tx) =>
      tx.announcement.findMany({
        where: { publishedById, audience: 'SECTION', sectionId: { in: sectionIds } },
        orderBy: { createdAt: 'desc' },
        take: 100,
      }),
    );
  }
}
