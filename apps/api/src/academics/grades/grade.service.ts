import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { parse } from 'csv-parse/sync';
import type { ExamKind, GradeRecord } from '@prisma/client';
import { GradeRepository, type UpsertGrade } from './grade.repository';
import { TenantContextStore } from '../../prisma/tenant-context';
import type { CreateGradeDto, ImportGradesDto } from './grade.dto';
import { TeacherScopeService } from '../../teacher-portal/scope/teacher-scope.service';
import { ExamSetupService, type GradeExams } from '../exams/exam-setup.service';
import { EXAM_KINDS, examOrder } from '../exams/exam-kinds';

export interface ImportResult {
  imported: number;
  failed: Array<{ row: number; error: string }>;
}

export interface ReportMark {
  assessment: string;
  examKind: ExamKind | null;
  semesterId: string | null;
  /** The semester's name and order, so the apps can show the marks term by term. */
  semesterName: string | null;
  semesterSequence: number | null;
  score: number;
  maxScore: number;
}

export interface SubjectReport {
  subject: string;
  count: number;
  /** Marks of the school's exams: total over total so far. Otherwise the average of each mark. */
  averagePercent: number;
  /** Set when every mark of the subject is one of the school's exams. */
  totalScore: number | null;
  totalMax: number | null;
  /** In semester order: first month, second month, participation, final, then named marks. */
  marks: ReportMark[];
}

export interface GradeReport {
  studentId: string;
  semesterId: string | null;
  /** The exams the student's grade has turned on (null: the grade has none set up). */
  exams: GradeExams;
  subjects: SubjectReport[];
  overallPercent: number;
}

@Injectable()
export class GradeService {
  constructor(
    private readonly repo: GradeRepository,
    private readonly teacherScope: TeacherScopeService,
    private readonly exams: ExamSetupService,
  ) {}

  async create(dto: CreateGradeDto): Promise<GradeRecord> {
    if (!(await this.repo.studentExists(dto.studentId))) {
      throw new BadRequestException('Student not found in this tenant');
    }
    // Teachers grade only students in their classes, in subjects they teach there.
    await this.teacherScope.assertGradeWrite([dto.studentId], dto.subject);
    if (dto.sectionId) await this.teacherScope.assertSection(dto.sectionId);
    // The class given decides the grade; otherwise the student's current class.
    const gradeId = dto.sectionId
      ? await this.exams.gradeOfSection(dto.sectionId)
      : ((await this.exams.gradeOfStudents([dto.studentId])).get(dto.studentId) ?? null);
    const exams = gradeId
      ? ((await this.exams.examsOfGrades([gradeId])).get(gradeId) ?? null)
      : null;
    const mark = this.exams.resolve(exams, dto, dto.semesterId ?? null);
    await this.exams.assertSemester(dto.semesterId ?? null, gradeId);
    if (dto.score > mark.maxScore) {
      throw new BadRequestException('score cannot exceed maxScore');
    }
    return this.repo.upsert({
      studentId: dto.studentId,
      subject: dto.subject,
      ...mark,
      score: dto.score,
      sectionId: dto.sectionId ?? null,
      semesterId: dto.semesterId ?? null,
      weight: dto.weight ?? null,
      gradedById: TenantContextStore.get()?.actorUserId ?? null,
    });
  }

  async list(studentId: string, semesterId?: string): Promise<GradeRecord[]> {
    await this.teacherScope.assertStudents([studentId]);
    const records = await this.repo.findForStudent(studentId, semesterId);
    // Teachers see only the subjects they teach in the student's class.
    return this.teacherScope.filterGrades(studentId, records);
  }

  // ----- Grade import engine (CSV) -----------------------------------------
  async importCsv(dto: ImportGradesDto): Promise<ImportResult> {
    let records: Record<string, string>[];
    try {
      records = parse(dto.csv, { columns: true, skip_empty_lines: true, trim: true });
    } catch {
      throw new BadRequestException('Could not parse CSV');
    }
    if (records.length === 0) throw new BadRequestException('CSV contains no data rows');

    const failed: ImportResult['failed'] = [];
    const valid: UpsertGrade[] = [];
    // Each student's grade's exams: a set-up grade takes only its exams, out of the school's marks.
    const ids = [
      ...new Set(records.map((r) => r.studentId).filter((id): id is string => !!id && isUuid(id))),
    ];
    const examsOf = await this.exams.examsOfStudents(ids);
    const gradeOf = await this.exams.gradeOfStudents(ids);

    records.forEach((record, index) => {
      const row = index + 2; // 1-based + header
      const { studentId, subject } = record;
      const score = Number(record.score);
      const rawKind = record.examKind?.trim().toUpperCase() || null;
      if (!studentId || !subject) {
        failed.push({ row, error: 'Missing studentId/subject' });
        return;
      }
      if (rawKind && !(EXAM_KINDS as readonly string[]).includes(rawKind)) {
        failed.push({ row, error: `Unknown examKind (use ${EXAM_KINDS.join(', ')})` });
        return;
      }
      const semesterId = record.semesterId || null;
      let mark;
      try {
        mark = this.exams.resolve(
          examsOf.get(studentId) ?? null,
          {
            examKind: rawKind as ExamKind | null,
            assessment: record.assessment,
            maxScore: record.maxScore ? Number(record.maxScore) : undefined,
          },
          semesterId,
        );
      } catch (e) {
        failed.push({ row, error: e instanceof Error ? e.message : 'Invalid mark' });
        return;
      }
      if (!Number.isFinite(score) || !Number.isFinite(mark.maxScore) || mark.maxScore <= 0) {
        failed.push({ row, error: 'Invalid score/maxScore' });
        return;
      }
      if (score > mark.maxScore) {
        failed.push({ row, error: 'score exceeds maxScore' });
        return;
      }
      valid.push({
        studentId,
        subject,
        ...mark,
        score,
        sectionId: record.sectionId || null,
        semesterId,
        weight: record.weight ? Number(record.weight) : null,
        gradedById: TenantContextStore.get()?.actorUserId ?? null,
      });
    });

    // Each semester must belong to the student's campus school year (another school's never fits).
    const checked = new Set<string>();
    for (const g of valid) {
      const key = `${g.semesterId}|${gradeOf.get(g.studentId) ?? ''}`;
      if (!g.semesterId || checked.has(key)) continue;
      await this.exams.assertSemester(g.semesterId, gradeOf.get(g.studentId) ?? null);
      checked.add(key);
    }

    // Teachers import only for their own students and subjects; one bad row refuses the file.
    for (const subject of new Set(valid.map((g) => g.subject))) {
      await this.teacherScope.assertGradeWrite(
        valid.filter((g) => g.subject === subject).map((g) => g.studentId),
        subject,
      );
    }
    for (const sectionId of new Set(
      valid.map((g) => g.sectionId).filter((x): x is string => !!x),
    )) {
      await this.teacherScope.assertSection(sectionId);
    }

    let imported = 0;
    for (const grade of valid) {
      try {
        await this.repo.upsert(grade);
        imported += 1;
      } catch {
        failed.push({ row: -1, error: `Failed to import grade for ${grade.studentId}` });
      }
    }
    return { imported, failed };
  }

  // ----- Grade report ------------------------------------------------------
  async report(studentId: string, semesterId?: string): Promise<GradeReport> {
    if (!(await this.repo.studentExists(studentId))) {
      throw new NotFoundException('Student not found');
    }
    await this.teacherScope.assertStudents([studentId]);
    const grades = await this.teacherScope.filterGrades(
      studentId,
      await this.repo.findForStudent(studentId, semesterId),
    );
    const exams = (await this.exams.examsOfStudents([studentId])).get(studentId) ?? null;
    const on = new Set(exams?.map((e) => e.kind) ?? []);
    const bySubject = new Map<string, ReportMark[]>();
    for (const grade of grades) {
      // An exam the school has since turned off no longer counts for the grade.
      if (exams && grade.examKind && !on.has(grade.examKind)) continue;
      const list = bySubject.get(grade.subject) ?? [];
      list.push({
        assessment: grade.assessment,
        examKind: grade.examKind,
        semesterId: grade.semesterId,
        semesterName: grade.semester?.name ?? null,
        semesterSequence: grade.semester?.sequence ?? null,
        score: Number(grade.score),
        maxScore: Number(grade.maxScore),
      });
      bySubject.set(grade.subject, list);
    }

    const subjects: SubjectReport[] = [...bySubject.entries()].map(([subject, marks]) => {
      marks.sort((a, b) => examOrder(a.examKind) - examOrder(b.examKind));
      // Marks of the school's exams add up (e.g. 18/20 + 35/40 = 53/60); named marks average.
      const allExams = marks.every((m) => m.examKind !== null);
      const totalScore = allExams ? round2(marks.reduce((sum, m) => sum + m.score, 0)) : null;
      const totalMax = allExams ? round2(marks.reduce((sum, m) => sum + m.maxScore, 0)) : null;
      const averagePercent =
        totalScore !== null && totalMax
          ? round2((totalScore / totalMax) * 100)
          : round2(marks.reduce((sum, m) => sum + (m.score / m.maxScore) * 100, 0) / marks.length);
      return { subject, count: marks.length, averagePercent, totalScore, totalMax, marks };
    });
    const overallPercent =
      subjects.length === 0
        ? 0
        : round2(subjects.reduce((sum, s) => sum + s.averagePercent, 0) / subjects.length);

    return { studentId, semesterId: semesterId ?? null, exams, subjects, overallPercent };
  }
}

function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}
