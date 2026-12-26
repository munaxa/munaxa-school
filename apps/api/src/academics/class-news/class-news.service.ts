import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { TenantContextStore } from '../../prisma/tenant-context';
import { NotificationEventBus } from '../../communication/engine/notification-event-bus';
import { NotificationEventType } from '../../communication/engine/notification-events';
import {
  ClassNewsRepository,
  type ClassDayWithEntries,
  type ExamScheduleWithEntries,
} from './class-news.repository';
import type { SaveClassDaysDto, SaveExamScheduleDto } from './class-news.dto';

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 24 * 60 * 60 * 1000;
const PUSH_BODY_CHARS = 160;

function day(value: string, field: string): Date {
  const iso = value.slice(0, 10);
  const d = new Date(`${iso}T00:00:00.000Z`);
  if (!ISO_DATE.test(iso) || Number.isNaN(d.getTime())) {
    throw new BadRequestException(`${field} must be YYYY-MM-DD`);
  }
  return d;
}

/** Today's date (UTC midnight) as the school's clock reads it. */
export function schoolToday(timeZone: string, now = new Date()): Date {
  const iso = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
  return new Date(`${iso}T00:00:00.000Z`);
}

function cleanEntries<T extends { subject: string }>(entries: T[]): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const e of entries) {
    const subject = e.subject.trim();
    const key = subject.toLowerCase();
    if (seen.has(key)) throw new BadRequestException(`${subject} is listed twice`);
    seen.add(key);
    out.push({ ...e, subject });
  }
  return out;
}

/**
 * The school office's daily summary of what each class studied, and each grade's exam schedule
 * (owner, 26 Dec 2026: what schools send on WhatsApp today). The office writes both on the admin
 * site; students and parents read them in their apps once sent or published, with one alert each.
 */
@Injectable()
export class ClassNewsService {
  constructor(
    private readonly repo: ClassNewsRepository,
    private readonly bus: NotificationEventBus,
  ) {}

  private actorUserId(): string {
    const id = TenantContextStore.get()?.actorUserId;
    if (!id) throw new ForbiddenException('Sign in to continue');
    return id;
  }

  // ----- Daily summaries (office) ------------------------------------------------

  listClassDays(date: string, gradeId?: string): Promise<ClassDayWithEntries[]> {
    return this.repo.classDaysOn(day(date, 'date'), gradeId || undefined);
  }

  async saveClassDays(dto: SaveClassDaysDto): Promise<ClassDayWithEntries[]> {
    const userId = this.actorUserId();
    const date = day(dto.date, 'date');
    const ids = [...new Set(dto.sectionIds)];
    const sections = await this.repo.sections(ids);
    if (sections.length !== ids.length) throw new NotFoundException('Class not found');
    const entries = cleanEntries(
      dto.entries.map((e) => ({ subject: e.subject, text: e.text.trim() })),
    ).filter((e) => e.text.length > 0);
    const note = dto.noteToParents?.trim() || null;
    if (dto.send && entries.length === 0 && !note) {
      throw new BadRequestException('Write at least one subject or a note before sending');
    }
    const saved: ClassDayWithEntries[] = [];
    for (const s of sections) {
      const { day: row, justSent } = await this.repo.saveClassDay({
        sectionId: s.id,
        date,
        noteToParents: note,
        entries,
        userId,
        send: dto.send === true,
      });
      if (justSent) await this.announceClassDay(row);
      saved.push(row);
    }
    return saved;
  }

  async deleteClassDay(id: string): Promise<void> {
    if (!(await this.repo.findClassDay(id))) throw new NotFoundException('Summary not found');
    await this.repo.deleteClassDay(id);
  }

  /** One alert to the class's students and parents, in the words the office wrote. */
  private async announceClassDay(d: ClassDayWithEntries): Promise<void> {
    const date = d.date.toISOString().slice(0, 10);
    const classEn = `${d.section.grade.nameEn} ${d.section.name}`.trim();
    const classAr = `${d.section.grade.nameAr} ${d.section.name}`.trim();
    const lines = d.entries.map((e) => `${e.subject}: ${e.text}`).join('\n');
    const body = lines || d.noteToParents || '';
    await this.bus.emit({
      type: NotificationEventType.ClassDaySent,
      recipients: { audience: 'SECTION', sectionId: d.sectionId },
      context: { ClassName: classEn, Date: date },
      content: {
        titleEn: `Today in class · ${classEn}`,
        titleAr: `اليوم في الصف · ${classAr}`,
        bodyEn: body,
        bodyAr: body,
      },
      pushBodyChars: PUSH_BODY_CHARS,
      idempotencyKey: `ClassDaySent:${d.id}`,
      data: { route: '/study', classDayId: d.id, date },
    });
  }

  // ----- Exam schedules (office) ---------------------------------------------------

  listExamSchedules(gradeId?: string): Promise<ExamScheduleWithEntries[]> {
    return this.repo.examSchedules(gradeId || undefined);
  }

  private async examInput(dto: SaveExamScheduleDto) {
    if (!(await this.repo.gradeExists(dto.gradeId))) throw new NotFoundException('Grade not found');
    const entries = dto.entries.map((e) => ({
      date: day(e.date, 'date'),
      subject: e.subject.trim(),
      material: e.material.trim(),
    }));
    return { gradeId: dto.gradeId, title: dto.title.trim(), entries };
  }

  async createExamSchedule(dto: SaveExamScheduleDto): Promise<ExamScheduleWithEntries> {
    return this.repo.createExamSchedule({
      ...(await this.examInput(dto)),
      userId: this.actorUserId(),
    });
  }

  async updateExamSchedule(id: string, dto: SaveExamScheduleDto): Promise<ExamScheduleWithEntries> {
    const schedule = await this.repo.findExamSchedule(id);
    if (!schedule) throw new NotFoundException('Exam schedule not found');
    // Its alerts went to this grade's families: a published schedule keeps its grade.
    if (schedule.publishedAt && dto.gradeId !== schedule.gradeId) {
      throw new ConflictException('A published exam schedule cannot move to another grade');
    }
    return this.repo.replaceExamSchedule(id, await this.examInput(dto));
  }

  /** Publish once: students and parents of every class in the grade get one alert. */
  async publishExamSchedule(id: string): Promise<ExamScheduleWithEntries> {
    const schedule = await this.repo.findExamSchedule(id);
    if (!schedule) throw new NotFoundException('Exam schedule not found');
    if (schedule.entries.length === 0) {
      throw new BadRequestException('Add at least one exam before publishing');
    }
    if (await this.repo.publishExamSchedule(id)) {
      const first = schedule.entries[0]!;
      for (const sectionId of await this.repo.sectionIdsOfGrade(schedule.gradeId)) {
        await this.bus.emit({
          type: NotificationEventType.ExamSchedulePublished,
          recipients: { audience: 'SECTION', sectionId },
          context: { Title: schedule.title },
          content: {
            titleEn: schedule.title,
            titleAr: schedule.title,
            bodyEn: `${schedule.entries.length} exams, the first on ${first.date.toISOString().slice(0, 10)} (${first.subject}).`,
            bodyAr: `${schedule.entries.length} امتحانات، أولها ${first.subject} بتاريخ ${first.date.toISOString().slice(0, 10)}.`,
          },
          pushBodyChars: PUSH_BODY_CHARS,
          idempotencyKey: `ExamSchedulePublished:${id}:${sectionId}`,
          data: { route: '/study', examScheduleId: id },
        });
      }
    }
    return (await this.repo.findExamSchedule(id))!;
  }

  async deleteExamSchedule(id: string): Promise<void> {
    if (!(await this.repo.findExamSchedule(id)))
      throw new NotFoundException('Exam schedule not found');
    await this.repo.deleteExamSchedule(id);
  }
}

/**
 * What a student or parent reads for one class: the sent daily summaries of the last 60 days and
 * the published exam schedules of the class's grade that still have an exam to come.
 */
@Injectable()
export class ClassNewsReader {
  constructor(private readonly repo: ClassNewsRepository) {}

  async classDays(sectionId: string | null): Promise<ClassDayWithEntries[]> {
    if (!sectionId) return [];
    const today = schoolToday(await this.repo.schoolTimezone(sectionId));
    return this.repo.sentClassDays(sectionId, new Date(today.getTime() - 60 * DAY_MS));
  }

  async exams(sectionId: string | null): Promise<ExamScheduleWithEntries[]> {
    if (!sectionId) return [];
    const [section] = await this.repo.sections([sectionId]);
    if (!section) return [];
    const today = schoolToday(await this.repo.schoolTimezone(sectionId));
    return this.repo.publishedExamSchedules(section.gradeId, today);
  }
}
