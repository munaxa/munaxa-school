import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Announcement, Homework, LessonPlan } from '@prisma/client';
import { TenantContextStore } from '../../prisma/tenant-context';
import {
  NOT_YOUR_CLASS,
  NOT_YOUR_SUBJECT,
  TeacherScopeService,
  subjectAllowed,
} from '../scope/teacher-scope.service';
import { TeacherPortalRepository } from '../teacher-portal.repository';
import { ClassroomRepository } from './classroom.repository';
import type { LessonPlanDto, UpdateLessonPlanDto } from './classroom.dto';

export interface ClassOverview {
  sectionId: string;
  studentCount: number;
  /** Share of attendance marks in the last 30 days that were present or late (0-100), or null. */
  attendanceRate: number | null;
  /** Average grade in the teacher's subjects, as a percentage (0-100), or null. */
  averagePercent: number | null;
  /** Students marked missing on homework due in the last 30 days (teacher's subjects). */
  missingHandIns: number;
  upcomingHomework: Homework[];
  recentMessages: Pick<Announcement, 'id' | 'title' | 'createdAt'>[];
}

const DAY_MS = 24 * 60 * 60 * 1000;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

/**
 * The teacher's class pages: an overview of one class and the teacher's own
 * lesson plans. Every call is limited to classes the signed-in teacher teaches; lesson plans are
 * also limited to subjects they teach there and to plans they wrote.
 */
@Injectable()
export class ClassroomService {
  constructor(
    private readonly scope: TeacherScopeService,
    private readonly teacherRepo: TeacherPortalRepository,
    private readonly repo: ClassroomRepository,
  ) {}

  private actorUserId(): string {
    const id = TenantContextStore.get()?.actorUserId;
    if (!id) throw new ForbiddenException('No teacher profile is linked to your account');
    return id;
  }

  private async myClasses(): Promise<{ teacherId: string; sectionIds: string[] }> {
    const teacher = await this.scope.requireTeacher();
    return { teacherId: teacher.id, sectionIds: await this.scope.sectionIdsForTeacher(teacher.id) };
  }

  private async requireMyClass(sectionId: string): Promise<{ teacherId: string }> {
    const { teacherId, sectionIds } = await this.myClasses();
    if (!sectionIds.includes(sectionId)) throw new ForbiddenException(NOT_YOUR_CLASS);
    return { teacherId };
  }

  // ----- Overview --------------------------------------------------------------

  async overview(sectionId: string): Promise<ClassOverview> {
    const { teacherId } = await this.requireMyClass(sectionId);
    const subjects = (await this.scope.subjectsBySection(teacherId, [sectionId])).get(sectionId);
    // A class teacher sees every subject; a subject teacher only theirs.
    const subjectFilter = subjects?.anySubject ? null : (subjects?.names ?? []);
    const now = new Date();
    const since = new Date(now.getTime() - 30 * DAY_MS);
    const today = new Date(`${now.toISOString().slice(0, 10)}T00:00:00.000Z`);
    const [students, stats, upcoming, messages] = await Promise.all([
      this.teacherRepo.roster(sectionId),
      this.repo.stats(sectionId, subjectFilter, since),
      this.repo.upcomingHomework(sectionId, today),
      this.repo.recentAnnouncements(sectionId),
    ]);
    const percents = stats.gradePercents;
    return {
      sectionId,
      studentCount: students.filter((s) => s.status === 'ACTIVE').length,
      attendanceRate:
        stats.attendanceMarks > 0
          ? round1((stats.attendancePresent / stats.attendanceMarks) * 100)
          : null,
      averagePercent:
        percents.length > 0 ? round1(percents.reduce((a, b) => a + b, 0) / percents.length) : null,
      missingHandIns: stats.missingHandIns,
      upcomingHomework: upcoming,
      recentMessages: messages.map((m) => ({ id: m.id, title: m.title, createdAt: m.createdAt })),
    };
  }

  // ----- Lesson plans ----------------------------------------------------------

  /** The teacher's own lesson plans for seven days from `from` (YYYY-MM-DD, default today). */
  async lessonPlans(from?: string): Promise<LessonPlan[]> {
    const { sectionIds } = await this.myClasses();
    if (from !== undefined && !ISO_DATE.test(from)) {
      throw new BadRequestException('from must be YYYY-MM-DD');
    }
    const start = new Date(`${from ?? new Date().toISOString().slice(0, 10)}T00:00:00.000Z`);
    if (Number.isNaN(start.getTime())) throw new BadRequestException('from must be YYYY-MM-DD');
    const end = new Date(start.getTime() + 6 * DAY_MS);
    return this.repo.lessonPlans(this.actorUserId(), sectionIds, start, end);
  }

  async createLessonPlan(dto: LessonPlanDto): Promise<LessonPlan> {
    const { teacherId } = await this.requireMyClass(dto.sectionId);
    const subjects = await this.scope.subjectsBySection(teacherId, [dto.sectionId]);
    if (!subjectAllowed(subjects.get(dto.sectionId), dto.subject)) {
      throw new ForbiddenException(NOT_YOUR_SUBJECT);
    }
    return this.repo.createLessonPlan({
      sectionId: dto.sectionId,
      subject: dto.subject.trim(),
      date: new Date(dto.date.slice(0, 10)),
      classNumber: dto.classNumber ?? null,
      title: dto.title.trim(),
      objectives: dto.objectives?.trim() || null,
      notes: dto.notes?.trim() || null,
      createdById: this.actorUserId(),
    });
  }

  /** Only the teacher who wrote a plan, in a class they still teach, can change it. */
  private async requireOwnPlan(id: string): Promise<LessonPlan> {
    const plan = await this.repo.findLessonPlan(id);
    const { sectionIds } = await this.myClasses();
    if (!plan || !sectionIds.includes(plan.sectionId) || plan.createdById !== this.actorUserId()) {
      throw new NotFoundException('Lesson plan not found');
    }
    return plan;
  }

  async updateLessonPlan(id: string, dto: UpdateLessonPlanDto): Promise<LessonPlan> {
    await this.requireOwnPlan(id);
    return this.repo.updateLessonPlan(id, {
      ...(dto.date ? { date: new Date(dto.date.slice(0, 10)) } : {}),
      ...(dto.classNumber !== undefined ? { classNumber: dto.classNumber } : {}),
      ...(dto.title !== undefined ? { title: dto.title.trim() } : {}),
      ...(dto.objectives !== undefined ? { objectives: dto.objectives.trim() || null } : {}),
      ...(dto.notes !== undefined ? { notes: dto.notes.trim() || null } : {}),
    });
  }

  async deleteLessonPlan(id: string): Promise<void> {
    await this.requireOwnPlan(id);
    await this.repo.deleteLessonPlan(id);
  }
}
