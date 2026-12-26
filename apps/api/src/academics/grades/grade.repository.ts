import { Injectable } from '@nestjs/common';
import type { ExamKind, GradeRecord } from '@prisma/client';
import { TenantRepository } from '../../common/tenant.repository';

/** A mark with its semester's name and order (null when the mark has no semester). */
export type GradeRecordWithSemester = GradeRecord & {
  semester: { name: string; sequence: number } | null;
};

export interface UpsertGrade {
  studentId: string;
  subject: string;
  assessment: string;
  examKind: ExamKind | null;
  score: number;
  maxScore: number;
  sectionId: string | null;
  semesterId: string | null;
  weight: number | null;
  gradedById: string | null;
}

@Injectable()
export class GradeRepository extends TenantRepository {
  /**
   * Idempotent upsert on (tenantId, studentId, subject, assessment, semesterId). The unique
   * has a nullable semesterId, so we use findFirst + update/create rather than a compound upsert.
   */
  upsert(grade: UpsertGrade): Promise<GradeRecord> {
    return this.run(async (tx, tenantId) => {
      const existing = await tx.gradeRecord.findFirst({
        where: {
          studentId: grade.studentId,
          subject: grade.subject,
          assessment: grade.assessment,
          semesterId: grade.semesterId,
        },
      });
      if (existing) {
        return tx.gradeRecord.update({
          where: { id: existing.id },
          data: {
            score: grade.score,
            maxScore: grade.maxScore,
            weight: grade.weight,
            examKind: grade.examKind,
            sectionId: grade.sectionId,
            gradedById: grade.gradedById,
          },
        });
      }
      return tx.gradeRecord.create({ data: { ...grade, tenantId } });
    });
  }

  findForStudent(studentId: string, semesterId?: string): Promise<GradeRecordWithSemester[]> {
    return this.run((tx) =>
      tx.gradeRecord.findMany({
        where: { studentId, ...(semesterId ? { semesterId } : {}) },
        // The semester's name and order travel with each mark, so the Parent app can group the
        // marks by semester (owner, 26 Dec 2026). Read-only, same tenant and row scope.
        include: { semester: { select: { name: true, sequence: true } } },
        orderBy: [{ subject: 'asc' }, { assessment: 'asc' }],
      }),
    );
  }

  studentExists(studentId: string): Promise<boolean> {
    return this.run(
      async (tx) =>
        (await tx.student.findFirst({ where: { id: studentId, deletedAt: null } })) !== null,
    );
  }
}
