import { Injectable } from '@nestjs/common';
import type { ExamKind, GradeExam } from '@prisma/client';
import { TenantRepository } from '../../common/tenant.repository';

export interface GradeRow {
  id: string;
  campusId: string;
  nameEn: string;
  nameAr: string;
  level: number;
}

@Injectable()
export class ExamSetupRepository extends TenantRepository {
  grades(campusId: string): Promise<GradeRow[]> {
    return this.run((tx) =>
      tx.grade.findMany({
        where: { campusId },
        select: { id: true, campusId: true, nameEn: true, nameAr: true, level: true },
        orderBy: { level: 'asc' },
      }),
    );
  }

  examsOf(gradeIds: string[]): Promise<GradeExam[]> {
    if (gradeIds.length === 0) return Promise.resolve([]);
    return this.run((tx) => tx.gradeExam.findMany({ where: { gradeId: { in: gradeIds } } }));
  }

  /** Ids of the given grades that belong to this school (RLS limits the read to the tenant). */
  async existingGradeIds(gradeIds: string[]): Promise<Set<string>> {
    const rows = await this.run((tx) =>
      tx.grade.findMany({ where: { id: { in: gradeIds } }, select: { id: true } }),
    );
    return new Set(rows.map((r) => r.id));
  }

  /** The grade of each student's current class. */
  async gradeOfStudents(studentIds: string[]): Promise<Map<string, string | null>> {
    if (studentIds.length === 0) return new Map();
    const rows = await this.run((tx) =>
      tx.student.findMany({
        where: { id: { in: studentIds } },
        select: { id: true, section: { select: { gradeId: true } } },
      }),
    );
    return new Map(rows.map((r) => [r.id, r.section?.gradeId ?? null]));
  }

  async gradeOfSection(sectionId: string): Promise<string | null> {
    const row = await this.run((tx) =>
      tx.section.findFirst({ where: { id: sectionId }, select: { gradeId: true } }),
    );
    return row?.gradeId ?? null;
  }

  /** Save every grade's four exams in one transaction, audited once. */
  save(
    grades: Array<{
      gradeId: string;
      exams: Array<{ kind: ExamKind; enabled: boolean; maxMark: number }>;
    }>,
  ): Promise<void> {
    return this.run(async (tx, tenantId) => {
      for (const g of grades) {
        for (const e of g.exams) {
          await tx.gradeExam.upsert({
            where: { gradeId_kind: { gradeId: g.gradeId, kind: e.kind } },
            create: {
              tenantId,
              gradeId: g.gradeId,
              kind: e.kind,
              enabled: e.enabled,
              maxMark: e.maxMark,
            },
            update: { enabled: e.enabled, maxMark: e.maxMark },
          });
        }
      }
      await this.writeAudit(tx, tenantId, {
        action: 'exams.setup_saved',
        entityType: 'Grade',
        entityId: grades[0]?.gradeId ?? tenantId,
        metadata: {
          grades: grades.map((g) => ({
            gradeId: g.gradeId,
            exams: g.exams.map((e) => `${e.kind}:${e.enabled ? e.maxMark : 'off'}`),
          })),
        },
      });
    });
  }
}
