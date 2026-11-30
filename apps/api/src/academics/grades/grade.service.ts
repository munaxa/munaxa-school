import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { parse } from 'csv-parse/sync';
import type { GradeRecord } from '@prisma/client';
import { GradeRepository, type UpsertGrade } from './grade.repository';
import { TenantContextStore } from '../../prisma/tenant-context';
import type { CreateGradeDto, ImportGradesDto } from './grade.dto';
import { TeacherScopeService } from '../../teacher-portal/scope/teacher-scope.service';

export interface ImportResult {
  imported: number;
  failed: Array<{ row: number; error: string }>;
}

export interface SubjectReport {
  subject: string;
  count: number;
  averagePercent: number;
}

export interface GradeReport {
  studentId: string;
  semesterId: string | null;
  subjects: SubjectReport[];
  overallPercent: number;
}

@Injectable()
export class GradeService {
  constructor(
    private readonly repo: GradeRepository,
    private readonly teacherScope: TeacherScopeService,
  ) {}

  async create(dto: CreateGradeDto): Promise<GradeRecord> {
    if (!(await this.repo.studentExists(dto.studentId))) {
      throw new BadRequestException('Student not found in this tenant');
    }
    if (dto.score > dto.maxScore) {
      throw new BadRequestException('score cannot exceed maxScore');
    }
    // Teachers grade only students in their classes, in subjects they teach there.
    await this.teacherScope.assertGradeWrite([dto.studentId], dto.subject);
    if (dto.sectionId) await this.teacherScope.assertSection(dto.sectionId);
    return this.repo.upsert(this.toUpsert(dto));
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

    records.forEach((record, index) => {
      const row = index + 2; // 1-based + header
      const { studentId, subject, assessment } = record;
      const score = Number(record.score);
      const maxScore = Number(record.maxScore);
      if (!studentId || !subject || !assessment) {
        failed.push({ row, error: 'Missing studentId/subject/assessment' });
        return;
      }
      if (!Number.isFinite(score) || !Number.isFinite(maxScore) || maxScore <= 0) {
        failed.push({ row, error: 'Invalid score/maxScore' });
        return;
      }
      if (score > maxScore) {
        failed.push({ row, error: 'score exceeds maxScore' });
        return;
      }
      valid.push({
        studentId,
        subject,
        assessment,
        score,
        maxScore,
        sectionId: record.sectionId || null,
        semesterId: record.semesterId || null,
        weight: record.weight ? Number(record.weight) : null,
        gradedById: TenantContextStore.get()?.actorUserId ?? null,
      });
    });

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
    const bySubject = new Map<string, { sumPercent: number; count: number }>();
    for (const grade of grades) {
      const percent = (Number(grade.score) / Number(grade.maxScore)) * 100;
      const entry = bySubject.get(grade.subject) ?? { sumPercent: 0, count: 0 };
      entry.sumPercent += percent;
      entry.count += 1;
      bySubject.set(grade.subject, entry);
    }

    const subjects: SubjectReport[] = [...bySubject.entries()].map(([subject, e]) => ({
      subject,
      count: e.count,
      averagePercent: round2(e.sumPercent / e.count),
    }));
    const overallPercent =
      subjects.length === 0
        ? 0
        : round2(subjects.reduce((sum, s) => sum + s.averagePercent, 0) / subjects.length);

    return { studentId, semesterId: semesterId ?? null, subjects, overallPercent };
  }

  private toUpsert(dto: CreateGradeDto): UpsertGrade {
    return {
      studentId: dto.studentId,
      subject: dto.subject,
      assessment: dto.assessment,
      score: dto.score,
      maxScore: dto.maxScore,
      sectionId: dto.sectionId ?? null,
      semesterId: dto.semesterId ?? null,
      weight: dto.weight ?? null,
      gradedById: TenantContextStore.get()?.actorUserId ?? null,
    };
  }
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}
