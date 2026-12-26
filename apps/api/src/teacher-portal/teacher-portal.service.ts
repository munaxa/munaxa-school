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
import { ExamSetupService, type GradeExams } from '../academics/exams/exam-setup.service';
import {
  NOT_YOUR_CLASS,
  NOT_YOUR_SUBJECT,
  TeacherScopeService,
  subjectAllowed,
} from './scope/teacher-scope.service';
import {
  TeacherPortalRepository,
  type RosterStudent,
  type SemesterRow,
  type TeacherClassRow,
} from './teacher-portal.repository';
import type {
  ClassMessageDto,
  HandInStatus,
  SaveClassGradesDto,
  SaveHandInsDto,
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
  /** Students with a hand-in mark (handed in, late, missing or excused). */
  markedCount: number;
}

export type TeacherDayWithAttendance = Omit<TeacherDay, 'classes'> & {
  /** Each lesson also says whether any attendance is saved for it on this day. */
  classes: Array<TeacherDay['classes'][number] & { attendanceTaken: boolean }>;
};

export interface HandInRow extends RosterStudent {
  /** null until the teacher marks the student for this homework. */
  handIn: HandInStatus | null;
  parentNotified: boolean;
}

export interface HandInsView {
  homework: Homework;
  /** False while the homework is not yet due: students cannot be marked missing before then. */
  canMarkMissing: boolean;
  students: HandInRow[];
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Today's calendar day (YYYY-MM-DD) in the school's timezone. */
function schoolToday(timeZone: string, now = new Date()): string {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone }).format(now);
  } catch {
    return now.toISOString().slice(0, 10);
  }
}

/**
 * A student may be marked missing from the due day onwards, counted in the school's own timezone
 * (the due date is a calendar day stored at 00:00 UTC).
 */
function isDue(dueDate: Date, timeZone: string, now = new Date()): boolean {
  return dueDate.toISOString().slice(0, 10) <= schoolToday(timeZone, now);
}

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
    private readonly exams: ExamSetupService,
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
  async day(date?: string): Promise<TeacherDayWithAttendance> {
    const teacher = await this.scope.requireTeacher();
    const day = await this.scheduling.getTeacherDay(teacher.id, toInstant(date));
    // Only the teacher's own classes are looked up: the lessons come from their own timetable.
    const mine = new Set(await this.scope.sectionIdsForTeacher(teacher.id));
    const sectionIds = [...new Set(day.classes.map((c) => c.sectionId))].filter((id) =>
      mine.has(id),
    );
    const taken = await this.repo.attendanceTaken(sectionIds, day.date);
    return {
      ...day,
      classes: day.classes.map((c) => ({
        ...c,
        attendanceTaken: taken.has(`${c.sectionId}:${c.classNumber}`),
      })),
    };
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
    const marked = await this.repo.markedCounts(rows.map((h) => h.id));
    return rows.map((h) => ({
      ...h,
      mine: h.assignedById === me,
      markedCount: marked.get(h.id) ?? 0,
    }));
  }

  /** Behaviour notes this teacher wrote in the last 30 days for students in one of their classes. */
  async myBehaviorNotes(sectionId: string) {
    await this.requireMyClass(sectionId);
    const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    return this.repo.behaviorNotesBy(this.actorUserId(), sectionId, since);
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

  // ----- Homework hand-ins --------------------------------------------------

  /**
   * Homework the teacher may mark: in a class they teach and a subject they teach there. Any
   * teacher of that subject in the class may mark it, not only the one who set it.
   */
  private async requireMarkableHomework(id: string): Promise<Homework> {
    const homework = await this.repo.findHomework(id);
    if (!homework) throw new NotFoundException('Homework not found');
    const { teacher, sectionIds } = await this.context();
    if (!sectionIds.includes(homework.sectionId)) throw new NotFoundException('Homework not found');
    // Another subject's homework in the teacher's class is "not found" too, not "forbidden".
    const bySection = await this.scope.subjectsBySection(teacher.id, [homework.sectionId]);
    if (!subjectAllowed(bySection.get(homework.sectionId), homework.subject)) {
      throw new NotFoundException('Homework not found');
    }
    return homework;
  }

  async handIns(id: string): Promise<HandInsView> {
    const homework = await this.requireMarkableHomework(id);
    const [students, marks, timeZone] = await Promise.all([
      this.repo.roster(homework.sectionId),
      this.repo.handIns(homework.id),
      this.repo.schoolTimezone(homework.sectionId),
    ]);
    const byStudent = new Map(marks.map((m) => [m.studentId, m]));
    return {
      homework,
      canMarkMissing: isDue(homework.dueDate, timeZone),
      students: students.map((st) => {
        const mark = byStudent.get(st.id);
        return {
          ...st,
          handIn: mark?.status ?? null,
          parentNotified: Boolean(mark?.parentNotifiedAt),
        };
      }),
    };
  }

  /**
   * Save the class's hand-ins (all or nothing). Each student newly marked missing has their parents
   * told once, in the parent app and by their usual channels, in English and Arabic.
   */
  async saveHandIns(
    id: string,
    dto: SaveHandInsDto,
  ): Promise<{ saved: number; parentsNotified: number }> {
    const homework = await this.requireMarkableHomework(id);
    const ids = dto.entries.map((e) => e.studentId);
    if (new Set(ids).size !== ids.length) {
      throw new BadRequestException('Each student can appear only once');
    }
    // Only students currently in the homework's class (checked here, not only by scope, so even
    // a teacher with school-wide rights cannot mark or message the family of another class).
    // Enrolled (active) students only: never the family of a withdrawn or graduated student.
    const roster = (await this.repo.roster(homework.sectionId)).filter(
      (st) => st.status === 'ACTIVE',
    );
    const byId = new Map(roster.map((st) => [st.id, st]));
    if (ids.some((sid) => !byId.has(sid))) {
      throw new BadRequestException('A student is not in this class');
    }
    const missing = dto.entries.filter((e) => e.status === 'MISSING');
    const timeZone = await this.repo.schoolTimezone(homework.sectionId);
    if (missing.length > 0 && !isDue(homework.dueDate, timeZone)) {
      throw new BadRequestException('Students can be marked missing only once the homework is due');
    }

    const saved = await this.repo.saveHandIns({
      homeworkId: homework.id,
      markedById: this.actorUserId(),
      entries: dto.entries,
    });

    let parentsNotified = 0;
    const dueDate = homework.dueDate.toISOString().slice(0, 10);
    for (const entry of missing) {
      if (!(await this.repo.claimParentNotice(homework.id, entry.studentId))) continue;
      const student = byId.get(entry.studentId)!;
      const parents = await this.repo.parentUserIds(entry.studentId);
      if (parents.length === 0) {
        // Nobody to tell yet: give the claim back so a save after a parent is linked can try.
        await this.repo.releaseParentNotice(homework.id, entry.studentId);
        continue;
      }
      // The claim is kept even if delivery fails part-way, so no parent is ever told twice.
      const { recipients } = await this.bus.emit({
        type: NotificationEventType.HomeworkMissing,
        recipients: { userIds: parents },
        context: {
          StudentName: `${student.firstNameEn} ${student.lastNameEn}`.trim(),
          StudentNameAr: `${student.firstNameAr} ${student.lastNameAr}`.trim(),
          Subject: homework.subject,
          HomeworkTitle: homework.title,
          DueDate: dueDate,
        },
        data: { studentId: entry.studentId, homeworkId: homework.id },
      });
      parentsNotified += recipients;
    }
    return { saved, parentsNotified };
  }

  // ----- Grades --------------------------------------------------------------

  /** Grades of the class's students, limited to the subjects this teacher teaches there. */
  async classGrades(
    sectionId: string,
    filter: { subject?: string; assessment?: string; semesterId?: string },
  ): Promise<{
    students: RosterStudent[];
    records: GradeRecord[];
    /** The class's grade's exams that are on (null: not set up, the teacher names marks). */
    exams: GradeExams;
    /** This year's semesters, and the one today falls in. */
    semesters: SemesterRow[];
    currentSemesterId: string | null;
  }> {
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
    const [exams, semesters, timezone] = await Promise.all([
      this.exams.examsOfSection(sectionId),
      this.repo.semestersOfSection(sectionId),
      this.repo.schoolTimezone(sectionId),
    ]);
    const today = schoolToday(timezone);
    const current = semesters.find((s) => s.startDate <= today && today <= s.endDate);
    return {
      students,
      records,
      exams,
      semesters,
      currentSemesterId: current?.id ?? null,
    };
  }

  async saveGrades(sectionId: string, dto: SaveClassGradesDto): Promise<{ saved: number }> {
    const { teacher } = await this.requireMyClass(sectionId);
    await this.requireMySubject(teacher.id, sectionId, dto.subject);
    const ids = dto.entries.map((e) => e.studentId);
    if (new Set(ids).size !== ids.length) {
      throw new BadRequestException('Each student can appear only once');
    }
    await this.scope.assertStudents(ids, sectionId);
    // A grade with exams set up takes only its exams that are on, out of the school's marks.
    const mark = this.exams.resolve(
      await this.exams.examsOfSection(sectionId),
      dto,
      dto.semesterId ?? null,
    );
    for (const e of dto.entries) {
      if (e.score > mark.maxScore) throw new BadRequestException('A score is above the maximum');
    }
    // Teachers enter marks only for a semester of the class's campus, in the active year.
    await this.exams.assertSemester(
      dto.semesterId ?? null,
      await this.exams.gradeOfSection(sectionId),
      true,
    );
    const saved = await this.repo.saveGrades({
      sectionId,
      subject: dto.subject.trim(),
      ...mark,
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
      // The teacher's own words for the class, in the language they wrote them.
      content: {
        titleEn: message.title,
        titleAr: message.title,
        bodyEn: message.body,
        bodyAr: message.body,
      },
      announcementId: message.id,
      data: { route: '/messages', announcementId: message.id },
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
