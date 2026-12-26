import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { ClassTimes } from '@prisma/client';
import { ClassTimesRepository, type ClassTimesWithGrades } from './class-times.repository';
import {
  buildClassDay,
  classTimesProblem,
  parseBreaks,
  type ClassDay,
  type ClassTimesRule,
} from './class-times';
import type { CreateClassTimesDto, SaveClassTimesDto } from './class-times.dto';

export interface ClassTimesView {
  id: string;
  campusId: string;
  name: string;
  firstClassStart: string;
  classCount: number;
  classMinutes: number;
  minutesBetweenClasses: number;
  breaks: ClassTimesRule['breaks'];
  gradeIds: string[];
  /** Every class and break of the day these times make. */
  day: ClassDay;
}

/** Read a stored row as a rule the pure functions understand. */
export function ruleOf(row: ClassTimes): ClassTimesRule {
  return {
    firstClassStart: row.firstClassStart,
    classCount: row.classCount,
    classMinutes: row.classMinutes,
    minutesBetweenClasses: row.minutesBetweenClasses,
    breaks: parseBreaks(row.breaks),
  };
}

/** Class times settings (owner, 26 Dec 2026). See class-times.ts for how a day is built. */
@Injectable()
export class ClassTimesService {
  constructor(private readonly repo: ClassTimesRepository) {}

  async list(campusId: string) {
    await this.requireCampus(campusId);
    const [rows, grades] = await Promise.all([
      this.repo.list(campusId),
      this.repo.grades(campusId),
    ]);
    return { grades, classTimes: rows.map(view) };
  }

  async create(dto: CreateClassTimesDto): Promise<ClassTimesView> {
    await this.requireCampus(dto.campusId);
    const { data, gradeIds } = await this.checked(dto.campusId, dto);
    return view(await this.repo.create(dto.campusId, data, gradeIds));
  }

  async update(id: string, dto: SaveClassTimesDto): Promise<ClassTimesView> {
    const existing = await this.repo.findById(id);
    if (!existing) throw new NotFoundException('Class times not found');
    const { data, gradeIds } = await this.checked(existing.campusId, dto);
    return view(await this.repo.update(id, existing.campusId, data, gradeIds));
  }

  async remove(id: string): Promise<void> {
    if (!(await this.repo.findById(id))) throw new NotFoundException('Class times not found');
    await this.repo.remove(id);
  }

  /** The class times a classroom follows, as a rule, or null when its grade has none. */
  async ruleForSection(sectionId: string): Promise<ClassTimesRule | null> {
    const row = await this.repo.forSection(sectionId);
    return row ? ruleOf(row) : null;
  }

  private async requireCampus(campusId: string): Promise<void> {
    if (!(await this.repo.campusExists(campusId))) {
      throw new BadRequestException('Campus not found in this school');
    }
  }

  private async checked(campusId: string, dto: SaveClassTimesDto) {
    const rule: ClassTimesRule = {
      firstClassStart: dto.firstClassStart,
      classCount: dto.classCount,
      classMinutes: dto.classMinutes,
      minutesBetweenClasses: dto.minutesBetweenClasses ?? 0,
      breaks: dto.breaks.map((b) => ({
        kind: b.kind,
        afterClass: b.afterClass,
        minutes: b.minutes,
      })),
    };
    const problem = classTimesProblem(rule);
    if (problem) throw new BadRequestException(problem);
    const gradeIds = [...new Set(dto.gradeIds)];
    if (
      gradeIds.length &&
      (await this.repo.countCampusGrades(campusId, gradeIds)) !== gradeIds.length
    ) {
      throw new BadRequestException('Every grade must be a grade of this campus');
    }
    const breaks = [...rule.breaks].sort((a, b) => a.afterClass - b.afterClass);
    return {
      gradeIds,
      data: {
        name: dto.name.trim(),
        firstClassStart: rule.firstClassStart,
        classCount: rule.classCount,
        classMinutes: rule.classMinutes,
        minutesBetweenClasses: rule.minutesBetweenClasses,
        breaks: breaks.map((b) => ({ ...b })),
      },
    };
  }
}

function view(row: ClassTimesWithGrades): ClassTimesView {
  const rule = ruleOf(row);
  return {
    id: row.id,
    campusId: row.campusId,
    name: row.name,
    ...rule,
    gradeIds: row.grades.map((g) => g.id),
    day: buildClassDay(rule),
  };
}
