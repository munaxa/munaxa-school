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

  /**
   * Whether the semester belongs to the school year of the grade's campus (optionally only the
   * active year). RLS limits the read to this school, so another school's semester never matches.
   */
  async semesterFitsGrade(
    semesterId: string,
    gradeId: string | null,
    activeYearOnly: boolean,
  ): Promise<boolean> {
    return this.run(async (tx) => {
      const grade = gradeId
        ? await tx.grade.findFirst({ where: { id: gradeId }, select: { campusId: true } })
        : null;
      const count = await tx.semester.count({
        where: {
          id: semesterId,
          ...(grade || activeYearOnly
            ? {
                academicYear: {
                  ...(grade ? { campusId: grade.campusId } : {}),
                  ...(activeYearOnly ? { status: 'ACTIVE' as const } : {}),
                },
              }
            : {}),
        },
      });
      return count > 0;
    });
  }

  /** The highest score already saved for each exam in this grade. */
  async highestScores(gradeId: string): Promise<Map<ExamKind, number>> {
    const rows = await this.run((tx) =>
      tx.gradeRecord.groupBy({
        by: ['examKind'],
        // Marks entered in this grade's classes (a mark with no class: the student's class now),
        // so a student's marks from the grade below last year do not count.
        where: {
          examKind: { not: null },
          OR: [{ section: { gradeId } }, { sectionId: null, student: { section: { gradeId } } }],
        },
        _max: { score: true },
      }),
    );
    const out = new Map<ExamKind, number>();
    for (const r of rows) {
      if (r.examKind && r._max.score !== null) out.set(r.examKind, Number(r._max.score));
    }
    return out;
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
