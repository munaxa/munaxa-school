import { BadRequestException, Injectable } from '@nestjs/common';
import type { ExamKind } from '@prisma/client';
import { ExamSetupRepository } from './exam-setup.repository';
import type { SaveExamSetupDto } from './exam-setup.dto';
import { DEFAULT_MAX_MARK, EXAM_KINDS, EXAM_NAME_EN } from './exam-kinds';

export interface ExamSetting {
  kind: ExamKind;
  enabled: boolean;
  maxMark: number;
}

export interface GradeExamSetup {
  id: string;
  nameEn: string;
  nameAr: string;
  level: number;
  /** False until the school saves this grade once; then teachers pick from its exams. */
  setUp: boolean;
  exams: ExamSetting[];
}

/** The exams a grade has turned on, in semester order. Null: the grade is not set up. */
export type GradeExams = Array<{ kind: ExamKind; maxMark: number }> | null;

/** What a mark is saved as once checked against its grade's exams. */
export interface ResolvedMark {
  assessment: string;
  maxScore: number;
  examKind: ExamKind | null;
}

/**
 * Exams per grade (owner, 26 Dec 2026). The school turns each of the four exams on or off for each
 * grade and sets the mark it is out of; both semesters follow the same choice. Once a grade is set
 * up, its marks must be for one of its exams that is on, and are out of that exam's mark.
 */
@Injectable()
export class ExamSetupService {
  constructor(private readonly repo: ExamSetupRepository) {}

  async list(campusId: string): Promise<{ grades: GradeExamSetup[] }> {
    const grades = await this.repo.grades(campusId);
    const rows = await this.repo.examsOf(grades.map((g) => g.id));
    return {
      grades: grades.map((g) => {
        const mine = rows.filter((r) => r.gradeId === g.id);
        return {
          id: g.id,
          nameEn: g.nameEn,
          nameAr: g.nameAr,
          level: g.level,
          setUp: mine.length > 0,
          exams: EXAM_KINDS.map((kind) => {
            const row = mine.find((r) => r.kind === kind);
            return row
              ? { kind, enabled: row.enabled, maxMark: Number(row.maxMark) }
              : { kind, enabled: false, maxMark: DEFAULT_MAX_MARK[kind] };
          }),
        };
      }),
    };
  }

  async save(dto: SaveExamSetupDto): Promise<{ saved: number }> {
    const ids = dto.grades.map((g) => g.gradeId);
    if (new Set(ids).size !== ids.length) {
      throw new BadRequestException('Each grade can appear only once');
    }
    const known = await this.repo.existingGradeIds(ids);
    if (ids.some((id) => !known.has(id))) throw new BadRequestException('Grade not found');
    for (const g of dto.grades) {
      const kinds = g.exams.map((e) => e.kind);
      if (new Set(kinds).size !== EXAM_KINDS.length) {
        throw new BadRequestException('Give each of the four exams once for every grade');
      }
      // A mark already saved must still fit: "out of" cannot drop below the highest score.
      const highest = await this.repo.highestScores(g.gradeId);
      for (const e of g.exams) {
        const top = highest.get(e.kind);
        if (e.enabled && top !== undefined && e.maxMark < top) {
          throw new BadRequestException(
            `${EXAM_NAME_EN[e.kind]}: a mark of ${top} is already saved, so it cannot be out of less`,
          );
        }
      }
    }
    await this.repo.save(dto.grades);
    return { saved: dto.grades.length };
  }

  /** The exams each grade has turned on (null for a grade that is not set up). */
  async examsOfGrades(gradeIds: string[]): Promise<Map<string, GradeExams>> {
    const unique = [...new Set(gradeIds)];
    const rows = await this.repo.examsOf(unique);
    const out = new Map<string, GradeExams>();
    for (const id of unique) {
      const mine = rows.filter((r) => r.gradeId === id);
      out.set(
        id,
        mine.length === 0
          ? null
          : EXAM_KINDS.flatMap((kind) => {
              const row = mine.find((r) => r.kind === kind && r.enabled);
              return row ? [{ kind, maxMark: Number(row.maxMark) }] : [];
            }),
      );
    }
    return out;
  }

  async examsOfSection(sectionId: string): Promise<GradeExams> {
    const gradeId = await this.repo.gradeOfSection(sectionId);
    if (!gradeId) return null;
    return (await this.examsOfGrades([gradeId])).get(gradeId) ?? null;
  }

  /** The grade of each student's current class (null without a class). */
  gradeOfStudents(studentIds: string[]): Promise<Map<string, string | null>> {
    return this.repo.gradeOfStudents(studentIds);
  }

  gradeOfSection(sectionId: string): Promise<string | null> {
    return this.repo.gradeOfSection(sectionId);
  }

  /**
   * A mark's semester must be one of this school's, in the school year of the grade's campus;
   * teachers enter marks only for the active year.
   */
  async assertSemester(
    semesterId: string | null,
    gradeId: string | null,
    activeYearOnly = false,
  ): Promise<void> {
    if (!semesterId) return;
    if (!(await this.repo.semesterFitsGrade(semesterId, gradeId, activeYearOnly))) {
      throw new BadRequestException(
        activeYearOnly
          ? "Pick a semester of this class's current school year"
          : "Pick a semester of this class's school year",
      );
    }
  }

  /** Each student's grade's exams (null when their grade is not set up or they have no class). */
  async examsOfStudents(studentIds: string[]): Promise<Map<string, GradeExams>> {
    const gradeOf = await this.repo.gradeOfStudents(studentIds);
    const byGrade = await this.examsOfGrades([...gradeOf.values()].filter((g): g is string => !!g));
    return new Map(
      studentIds.map((id) => {
        const gradeId = gradeOf.get(id);
        return [id, gradeId ? (byGrade.get(gradeId) ?? null) : null];
      }),
    );
  }

  /**
   * Checks one mark against its grade's exams. A set-up grade takes only its exams that are on,
   * named and marked out of as the school set them, and only for a semester. A grade that is not
   * set up keeps the teacher's own name and maximum.
   */
  resolve(
    exams: GradeExams,
    input: { examKind?: ExamKind | null; assessment?: string; maxScore?: number },
    semesterId: string | null,
  ): ResolvedMark {
    if (exams) {
      if (!input.examKind) {
        throw new BadRequestException("Pick one of this grade's exams");
      }
      const exam = exams.find((e) => e.kind === input.examKind);
      if (!exam) throw new BadRequestException('This exam is turned off for this grade');
      if (!semesterId) throw new BadRequestException('Pick the semester for this exam');
      return { assessment: EXAM_NAME_EN[exam.kind], maxScore: exam.maxMark, examKind: exam.kind };
    }
    if (input.examKind) {
      throw new BadRequestException('This grade has no exams set up in Settings > Exams');
    }
    const assessment = input.assessment?.trim();
    if (!assessment || !input.maxScore || input.maxScore <= 0) {
      throw new BadRequestException('Give the mark a name and the mark it is out of');
    }
    return { assessment, maxScore: input.maxScore, examKind: null };
  }
}
