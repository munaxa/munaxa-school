import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Announcement, GradeRecord, Homework, Teacher } from '@prisma/client';
import { SchedulingService, type TeacherDay } from '../scheduling/scheduling.service';
import { NotificationEventBus } from '../communication/engine/notification-event-bus';
import { NotificationEventType } from '../communication/engine/notification-events';
import { TenantContextStore } from '../prisma/tenant-context';
import {
  NOT_YOUR_CLASS,
  NOT_YOUR_SUBJECT,
  TeacherScopeService,
  subjectAllowed,
} from './scope/teacher-scope.service';
import {
  TeacherPortalRepository,
  type RosterStudent,
  type TeacherClassRow,
} from './teacher-portal.repository';
import type {
  ClassMessageDto,
  SaveClassGradesDto,
  TeacherHomeworkDto,
  UpdateTeacherHomeworkDto,
} from './teacher-portal.dto';

export interface TeacherClass extends TeacherClassRow {
  /** Subjects this teacher teaches in the class; empty with `anySubject` for a class teacher. */
  subjects: string[];
  anySubject: boolean;
}

export interface TeacherProfile {
  id: string;
  firstNameEn: string;
  lastNameEn: string;
  firstNameAr: string;
  lastNameAr: string;
  specialization: string | null;
  classCount: number;
}

export interface TeacherHomework extends Homework {
  mine: boolean;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * The teacher app: every read and write resolves the signed-in teacher (`Teacher.userId`) and is
 * limited to the classes they teach. Nothing here returns school-wide data, other teachers'
 * classes, or admin activity.
 */
@Injectable()
export class TeacherPortalService {
  constructor(
    private readonly scope: TeacherScopeService,
    private readonly repo: TeacherPortalRepository,
    private readonly scheduling: SchedulingService,
    private readonly bus: NotificationEventBus,
  ) {}

  private actorUserId(): string {
    const id = TenantContextStore.get()?.actorUserId;
    if (!id) throw new ForbiddenException('No teacher profile is linked to your account');
    return id;
  }

  private async context(): Promise<{ teacher: Teacher; sectionIds: string[] }> {
    const teacher = await this.scope.requireTeacher();
    const sectionIds = await this.scope.sectionIdsForTeacher(teacher.id);
    return { teacher, sectionIds };
  }

  private async requireMyClass(sectionId: string): Promise<{ teacher: Teacher }> {
    const { teacher, sectionIds } = await this.context();
    if (!sectionIds.includes(sectionId)) throw new ForbiddenException(NOT_YOUR_CLASS);
    return { teacher };
  }

  private async requireMySubject(teacherId: string, sectionId: string, subject: string) {
    const bySection = await this.scope.subjectsBySection(teacherId, [sectionId]);
    if (!subjectAllowed(bySection.get(sectionId), subject)) {
      throw new ForbiddenException(NOT_YOUR_SUBJECT);
    }
  }

  // ----- Profile and classes -------------------------------------------------

  async me(): Promise<TeacherProfile> {
    const { teacher, sectionIds } = await this.context();
    return {
      id: teacher.id,
      firstNameEn: teacher.firstNameEn,
      lastNameEn: teacher.lastNameEn,
      firstNameAr: teacher.firstNameAr,
      lastNameAr: teacher.lastNameAr,
      specialization: teacher.specialization,
      classCount: sectionIds.length,
    };
  }

  async classes(): Promise<TeacherClass[]> {
    const { teacher, sectionIds } = await this.context();
    const [rows, subjects] = await Promise.all([
      this.repo.classes(sectionIds),
      this.scope.subjectsBySection(teacher.id, sectionIds),
    ]);
    return rows.map((r) => {
      const s = subjects.get(r.sectionId);
      return { ...r, subjects: s?.names ?? [], anySubject: s?.anySubject ?? false };
    });
  }

  async roster(sectionId: string): Promise<RosterStudent[]> {
    await this.requireMyClass(sectionId);
    return this.repo.roster(sectionId);
  }

  // ----- Timetable -----------------------------------------------------------

  /**
   * The teacher's day. `date` (YYYY-MM-DD) is resolved at 12:00 UTC, which falls on the same
   * calendar day in every school timezone between UTC-11 and UTC+11; without it, "now".
   */
  async day(date?: string): Promise<TeacherDay> {
    const teacher = await this.scope.requireTeacher();
    return this.scheduling.getTeacherDay(teacher.id, toInstant(date));
  }

  /** Seven consecutive days from `from` (default today). */
  async week(from?: string): Promise<TeacherDay[]> {
    const teacher = await this.scope.requireTeacher();
    const start = toInstant(from);
    const days: TeacherDay[] = [];
    for (let i = 0; i < 7; i += 1) {
      const at = new Date(start.getTime() + i * 24 * 60 * 60 * 1000);
      days.push(await this.scheduling.getTeacherDay(teacher.id, at));
    }
    return days;
  }

  // ----- Homework ------------------------------------------------------------

  async listHomework(sectionId?: string): Promise<TeacherHomework[]> {
    const { sectionIds } = await this.context();
    if (sectionId && !sectionIds.includes(sectionId)) throw new ForbiddenException(NOT_YOUR_CLASS);
    const me = this.actorUserId();
    const rows = await this.repo.homework(sectionId ? [sectionId] : sectionIds);
    return rows.map((h) => ({ ...h, mine: h.assignedById === me }));
  }

  async createHomework(dto: TeacherHomeworkDto): Promise<Homework> {
    const { teacher } = await this.requireMyClass(dto.sectionId);
    await this.requireMySubject(teacher.id, dto.sectionId, dto.subject);
    return this.repo.createHomework({
      sectionId: dto.sectionId,
      subject: dto.subject.trim(),
      title: dto.title.trim(),
      description: dto.description?.trim() || null,
      dueDate: new Date(dto.dueDate),
      assignedById: this.actorUserId(),
    });
  }

  /** Teachers change or remove only homework they set themselves, in a class they still teach. */
  private async requireOwnHomework(id: string): Promise<Homework> {
    const homework = await this.repo.findHomework(id);
    if (!homework) throw new NotFoundException('Homework not found');
    const { sectionIds } = await this.context();
    if (!sectionIds.includes(homework.sectionId)) throw new NotFoundException('Homework not found');
    if (homework.assignedById !== this.actorUserId()) {
      throw new ForbiddenException('You can change only homework you set');
    }
    return homework;
  }

  async updateHomework(id: string, dto: UpdateTeacherHomeworkDto): Promise<Homework> {
    await this.requireOwnHomework(id);
    return this.repo.updateHomework(id, {
      ...(dto.title !== undefined ? { title: dto.title.trim() } : {}),
      ...(dto.description !== undefined ? { description: dto.description.trim() || null } : {}),
      ...(dto.dueDate ? { dueDate: new Date(dto.dueDate) } : {}),
    });
  }

  async deleteHomework(id: string): Promise<void> {
    await this.requireOwnHomework(id);
    await this.repo.deleteHomework(id);
  }

  // ----- Grades --------------------------------------------------------------

  /** Grades of the class's students, limited to the subjects this teacher teaches there. */
  async classGrades(
    sectionId: string,
    filter: { subject?: string; assessment?: string; semesterId?: string },
  ): Promise<{ students: RosterStudent[]; records: GradeRecord[] }> {
    const { teacher } = await this.requireMyClass(sectionId);
    const subjects = (await this.scope.subjectsBySection(teacher.id, [sectionId])).get(sectionId);
    if (filter.subject && !subjectAllowed(subjects, filter.subject)) {
      throw new ForbiddenException(NOT_YOUR_SUBJECT);
    }
    const students = await this.repo.roster(sectionId);
    const subjectFilter = filter.subject
      ? [filter.subject.trim()]
      : subjects?.anySubject
        ? undefined
        : (subjects?.names ?? []);
    const records = await this.repo.classGrades(
      students.map((s) => s.id),
      { subjects: subjectFilter, assessment: filter.assessment, semesterId: filter.semesterId },
    );
    return { students, records };
  }

  async saveGrades(sectionId: string, dto: SaveClassGradesDto): Promise<{ saved: number }> {
    const { teacher } = await this.requireMyClass(sectionId);
    await this.requireMySubject(teacher.id, sectionId, dto.subject);
    const ids = dto.entries.map((e) => e.studentId);
    if (new Set(ids).size !== ids.length) {
      throw new BadRequestException('Each student can appear only once');
    }
    await this.scope.assertStudents(ids, sectionId);
    for (const e of dto.entries) {
      if (e.score > dto.maxScore) throw new BadRequestException('A score is above the maximum');
    }
    if (dto.semesterId && !(await this.repo.semesterExists(dto.semesterId))) {
      throw new BadRequestException('Semester not found');
    }
    const saved = await this.repo.saveGrades({
      sectionId,
      subject: dto.subject.trim(),
      assessment: dto.assessment.trim(),
      maxScore: dto.maxScore,
      semesterId: dto.semesterId ?? null,
      weight: dto.weight ?? null,
      gradedById: this.actorUserId(),
      entries: dto.entries,
    });
    return { saved };
  }

  // ----- Class messages ------------------------------------------------------

  /** A message to one of the teacher's classes: its students and their parents get it. */
  async sendClassMessage(dto: ClassMessageDto): Promise<Announcement & { recipients: number }> {
    await this.requireMyClass(dto.sectionId);
    const message = await this.repo.createClassMessage({
      sectionId: dto.sectionId,
      title: dto.title.trim(),
      body: dto.body.trim(),
      publishedById: this.actorUserId(),
    });
    const { recipients } = await this.bus.emit({
      type: NotificationEventType.AnnouncementCreated,
      recipients: { audience: 'SECTION', sectionId: dto.sectionId },
      title: message.title,
      body: message.body,
      context: { Body: message.body },
      announcementId: message.id,
    });
    return { ...message, recipients };
  }

  async sentMessages(): Promise<Announcement[]> {
    const { sectionIds } = await this.context();
    return this.repo.sentMessages(this.actorUserId(), sectionIds);
  }
}

function toInstant(date?: string): Date {
  if (!date) return new Date();
  if (!ISO_DATE.test(date)) throw new BadRequestException('date must be YYYY-MM-DD');
  const at = new Date(`${date}T12:00:00.000Z`);
  if (Number.isNaN(at.getTime())) throw new BadRequestException('date must be YYYY-MM-DD');
  return at;
}
