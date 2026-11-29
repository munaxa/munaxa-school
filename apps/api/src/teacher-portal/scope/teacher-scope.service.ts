import { ForbiddenException, Injectable } from '@nestjs/common';
import type { Teacher } from '@prisma/client';
import { Permission } from '@school/domain';
import { TenantRepository } from '../../common/tenant.repository';
import { TenantContextStore } from '../../prisma/tenant-context';

/**
 * Permissions that mark a caller as acting school-wide on academics (principal, vice principal,
 * school admin, timetable managers). Teachers hold none of them.
 */
const SCHOOL_WIDE_PERMISSIONS: readonly string[] = [
  Permission.SECTION_MANAGE,
  Permission.TIMETABLE_MANAGE,
  Permission.ATTENDANCE_CONFIGURE,
];

/**
 * Permissions only teaching staff hold by default. A caller with one of these and no school-wide
 * permission is treated as a teacher even when no Teacher profile is linked yet, so an unlinked
 * teacher login is refused rather than left with school-wide reach.
 */
const TEACHING_PERMISSIONS: readonly string[] = [
  Permission.HOMEWORK_MANAGE,
  Permission.GRADE_IMPORT,
  Permission.ATTENDANCE_CREATE,
];

/** System roles whose holders act as family (a parent or a student), never as staff. */
const FAMILY_ROLE_KEYS: readonly string[] = ['Parent', 'Student'];

/**
 * What a restricted caller may reach. `null` from {@link TeacherScopeService.scope} means the
 * caller is not restricted (school-wide staff, or staff who neither teach nor act as family).
 */
export interface CallerScope {
  /** Restricted as a teacher (Teacher profile, or teaching permissions without one). */
  teacher: boolean;
  /** Restricted as family (Parent or Student profile, or a Parent/Student role). */
  family: boolean;
  /** Acts as a parent (Parent profile or role). */
  parent: boolean;
  /** Acts as a student (Student profile or role). */
  student: boolean;
  /** Sections the caller teaches (read and write). */
  teachSections: string[];
  /** Students the caller may read as family: their own children, or themselves. */
  familyStudents: string[];
  /** Current sections of those students (read only: homework, class messages). */
  familySections: string[];
}

/** One scope per request: the context object lives exactly as long as the request. */
const scopeCache = new WeakMap<object, Promise<CallerScope | null>>();

export const NOT_YOUR_CLASS = 'This class is not one of yours';
export const NOT_YOUR_SUBJECT = 'You do not teach this subject in this class';
export const NOT_YOUR_STUDENT = 'This student is not in your classes or linked to your account';

export interface ClassSubjects {
  /** True when the teacher is assigned to the class without a subject (class teacher). */
  anySubject: boolean;
  /** Subject names (English and Arabic) the teacher teaches in this class. */
  names: string[];
}

/** Whether a subject name is one the teacher teaches in the class (case-insensitive). */
export function subjectAllowed(subjects: ClassSubjects | undefined, subject: string): boolean {
  if (!subjects) return false;
  if (subjects.anySubject) return true;
  const wanted = subject.trim().toLocaleLowerCase();
  return subjects.names.some((n) => n.toLocaleLowerCase() === wanted);
}

/**
 * Row-scopes teachers to their own classes (H-6, M-8). A teacher's classes are the sections they
 * are assigned to (`TeacherSection`) plus the sections where they teach a lesson in a PUBLISHED
 * timetable. School-wide staff are not restricted (RLS still scopes them to their tenant).
 *
 * Used by the teacher app (`/teacher/*`) and by the shared attendance, homework, grade, section and
 * student endpoints, so the same rule holds on every surface a teacher can reach.
 */
/** Published, not deleted, and its semester has not ended (old timetables stop counting). */
function currentPublishedPlan() {
  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);
  return {
    status: 'PUBLISHED' as const,
    deletedAt: null,
    semester: { endDate: { gte: today } },
  };
}

@Injectable()
export class TeacherScopeService extends TenantRepository {
  private permissions(): string[] {
    return TenantContextStore.get()?.permissions ?? [];
  }

  /** True for principals, admins and timetable managers (not restricted to their own classes). */
  isSchoolWide(): boolean {
    if (TenantContextStore.isPlatform()) return true;
    const held = this.permissions();
    return SCHOOL_WIDE_PERMISSIONS.some((p) => held.includes(p));
  }

  /** The Teacher profile linked to the acting user, if any. */
  async currentTeacher(): Promise<Teacher | null> {
    const userId = TenantContextStore.get()?.actorUserId;
    if (!userId) return null;
    return this.run((tx) => tx.teacher.findFirst({ where: { userId, deletedAt: null } }));
  }

  /** The acting teacher, or 403 when no Teacher profile is linked to the account. */
  async requireTeacher(): Promise<Teacher> {
    const teacher = await this.currentTeacher();
    if (!teacher) throw new ForbiddenException('No teacher profile is linked to your account');
    return teacher;
  }

  /** Every section the teacher teaches (assignments + published timetable lessons). */
  async sectionIdsForTeacher(teacherId: string): Promise<string[]> {
    return this.run(async (tx) => {
      const [assigned, scheduled] = await Promise.all([
        tx.teacherSection.findMany({ where: { teacherId }, select: { sectionId: true } }),
        tx.scheduledClass.findMany({
          where: {
            teacherId,
            sectionTimetable: { deletedAt: null, plan: currentPublishedPlan() },
          },
          select: { sectionTimetable: { select: { sectionId: true } } },
        }),
      ]);
      return [
        ...new Set([
          ...assigned.map((a) => a.sectionId),
          ...scheduled.map((s) => s.sectionTimetable.sectionId),
        ]),
      ];
    });
  }

  /** The acting user's Parent and Student profiles and whether they hold a family role. */
  private async familyProfile(): Promise<{
    parentId: string | null;
    studentId: string | null;
    roleKeys: string[];
  }> {
    const userId = TenantContextStore.get()?.actorUserId;
    if (!userId) return { parentId: null, studentId: null, roleKeys: [] };
    return this.run(async (tx) => {
      const [parent, student, roles] = await Promise.all([
        tx.parent.findFirst({ where: { userId, deletedAt: null }, select: { id: true } }),
        tx.student.findFirst({ where: { userId, deletedAt: null }, select: { id: true } }),
        tx.userRole.findMany({
          where: { userId, role: { key: { in: [...FAMILY_ROLE_KEYS] } } },
          select: { role: { select: { key: true } } },
        }),
      ]);
      return {
        parentId: parent?.id ?? null,
        studentId: student?.id ?? null,
        roleKeys: roles.map((r) => r.role.key),
      };
    });
  }

  private async computeScope(): Promise<CallerScope | null> {
    if (this.isSchoolWide()) return null;
    const held = this.permissions();
    const [teacherProfile, family] = await Promise.all([
      this.currentTeacher(),
      this.familyProfile(),
    ]);
    const teacher = teacherProfile !== null || TEACHING_PERMISSIONS.some((p) => held.includes(p));
    // Family reach follows the Parent/Student role, not a linked profile alone: a secretary who is
    // also a parent at the school keeps their staff view (review L-4).
    const parent = family.roleKeys.includes('Parent');
    const student = family.roleKeys.includes('Student');
    const isFamily = parent || student;
    if (!teacher && !isFamily) return null;

    const teachSections = teacherProfile ? await this.sectionIdsForTeacher(teacherProfile.id) : [];
    const familyStudents: string[] = [];
    if (student && family.studentId) familyStudents.push(family.studentId);
    if (parent && family.parentId) {
      const links = await this.run((tx) =>
        tx.parentStudent.findMany({
          where: { parentId: family.parentId!, student: { deletedAt: null } },
          select: { studentId: true },
        }),
      );
      familyStudents.push(...links.map((l) => l.studentId));
    }
    const familySections =
      familyStudents.length === 0
        ? []
        : (
            await this.run((tx) =>
              tx.student.findMany({
                where: { id: { in: familyStudents }, sectionId: { not: null } },
                select: { sectionId: true },
              }),
            )
          ).map((r) => r.sectionId as string);
    return {
      teacher,
      family: isFamily,
      parent,
      student,
      teachSections,
      familyStudents: [...new Set(familyStudents)],
      familySections: [...new Set(familySections)],
    };
  }

  /**
   * What the caller may reach, or `null` when not restricted. Teachers are limited to the classes
   * they teach; parents to their children; students to themselves. An unlinked teacher or family
   * login gets empty lists (sees nothing) rather than school-wide reach.
   */
  scope(): Promise<CallerScope | null> {
    const ctx = TenantContextStore.get();
    if (!ctx) return this.computeScope();
    let cached = scopeCache.get(ctx);
    if (!cached) {
      cached = this.computeScope();
      scopeCache.set(ctx, cached);
    }
    return cached;
  }

  /**
   * The sections the caller may list, or `null` when not restricted: the classes they teach plus,
   * for family, the classes of their children (or their own class).
   */
  async allowedSectionIds(): Promise<string[] | null> {
    const scope = await this.scope();
    if (!scope) return null;
    return [...new Set([...scope.teachSections, ...scope.familySections])];
  }

  /**
   * 403 unless the caller may act on this section. `write` (the default) needs a class the caller
   * teaches; `read` also accepts the class of a family member.
   */
  async assertSection(sectionId: string, mode: 'read' | 'write' = 'write'): Promise<void> {
    const scope = await this.scope();
    if (!scope) return;
    if (scope.teachSections.includes(sectionId)) return;
    if (mode === 'read' && scope.familySections.includes(sectionId)) return;
    throw new ForbiddenException(NOT_YOUR_CLASS);
  }

  /**
   * 403 unless every student is in one of the caller's classes (or, with `sectionId`, in that
   * class, which must be one the caller teaches). Family callers may reach only their own
   * children or themselves, and never with `sectionId` (a class-wide action).
   */
  async assertStudents(
    studentIds: string[],
    sectionId?: string,
    mode: 'read' | 'write' = 'read',
  ): Promise<void> {
    const scope = await this.scope();
    if (!scope) return;
    const unique = [...new Set(studentIds)];
    if (sectionId && !scope.teachSections.includes(sectionId)) {
      throw new ForbiddenException(NOT_YOUR_CLASS);
    }
    if (unique.length === 0) return;
    // Family reach is read-only: a teacher who is also a parent writes only for students in the
    // classes they teach (review L-5).
    const rest =
      sectionId || mode === 'write'
        ? unique
        : unique.filter((id) => !scope.familyStudents.includes(id));
    if (rest.length === 0) return;
    const sections = sectionId ? [sectionId] : scope.teachSections;
    const found =
      sections.length === 0
        ? 0
        : await this.run((tx) =>
            tx.student.count({
              where: { id: { in: rest }, deletedAt: null, sectionId: { in: sections } },
            }),
          );
    if (found !== rest.length) throw new ForbiddenException(NOT_YOUR_STUDENT);
  }

  /**
   * A Prisma `where` fragment limiting a Student query to what the caller may see, or `null`
   * when not restricted.
   */
  async studentWhere(): Promise<{ OR: object[] } | null> {
    const scope = await this.scope();
    if (!scope) return null;
    return {
      OR: [{ sectionId: { in: scope.teachSections } }, { id: { in: scope.familyStudents } }],
    };
  }

  /**
   * Every student the caller may see, or `null` when not restricted: the students of the classes
   * they teach plus their own children (or themselves).
   */
  async allowedStudentIds(): Promise<string[] | null> {
    const where = await this.studentWhere();
    if (!where) return null;
    const rows = await this.run((tx) =>
      tx.student.findMany({ where: { deletedAt: null, ...where }, select: { id: true } }),
    );
    return rows.map((r) => r.id);
  }

  /**
   * For a restricted teacher, the subjects they teach in each of their classes; `null` when the
   * caller is not restricted as a teacher. Used to hide other teachers' grades.
   */
  async teacherSubjects(): Promise<Map<string, ClassSubjects> | null> {
    const scope = await this.scope();
    if (!scope || !scope.teacher) return null;
    const teacher = await this.currentTeacher();
    if (!teacher) return new Map();
    return this.subjectsBySection(teacher.id, scope.teachSections);
  }

  /** For a restricted teacher: 403 unless they teach `subject` in `sectionId`. */
  async assertSubject(sectionId: string, subject: string): Promise<void> {
    const subjects = await this.teacherSubjects();
    if (!subjects) return;
    if (!subjectAllowed(subjects.get(sectionId), subject)) {
      throw new ForbiddenException(NOT_YOUR_SUBJECT);
    }
  }

  /**
   * For a restricted teacher: 403 unless they created the record (`createdById` is the user who
   * set the homework or recorded the behavior note). Keeps one teacher from changing another's.
   */
  async assertOwnRecord(createdById: string | null, message: string): Promise<void> {
    const scope = await this.scope();
    if (!scope || !scope.teacher) return;
    const userId = TenantContextStore.get()?.actorUserId;
    if (!userId || createdById !== userId) throw new ForbiddenException(message);
  }

  /**
   * Grades of one student that the caller may see: a restricted teacher sees only the subjects
   * they teach in the student's class (all of them as class teacher, or for their own child).
   */
  async filterGrades<T extends { subject: string }>(studentId: string, records: T[]): Promise<T[]> {
    const scope = await this.scope();
    if (!scope || !scope.teacher || scope.familyStudents.includes(studentId)) return records;
    const student = await this.run((tx) =>
      tx.student.findFirst({ where: { id: studentId }, select: { sectionId: true } }),
    );
    if (!student?.sectionId) return [];
    const subjects = (await this.teacherSubjects())?.get(student.sectionId);
    return records.filter((r) => subjectAllowed(subjects, r.subject));
  }

  /** Subjects a teacher teaches per class: assignments plus published timetable lessons. */
  subjectsBySection(teacherId: string, sectionIds: string[]): Promise<Map<string, ClassSubjects>> {
    return this.run(async (tx) => {
      const [assigned, scheduled] = await Promise.all([
        tx.teacherSection.findMany({
          where: { teacherId, sectionId: { in: sectionIds } },
          select: { sectionId: true, subject: true },
        }),
        tx.scheduledClass.findMany({
          where: {
            teacherId,
            sectionTimetable: {
              sectionId: { in: sectionIds },
              deletedAt: null,
              plan: currentPublishedPlan(),
            },
          },
          select: {
            subject: { select: { nameEn: true, nameAr: true } },
            sectionTimetable: { select: { sectionId: true } },
          },
        }),
      ]);
      const out = new Map<string, ClassSubjects>();
      const entry = (id: string) => {
        let e = out.get(id);
        if (!e) {
          e = { anySubject: false, names: [] };
          out.set(id, e);
        }
        return e;
      };
      for (const a of assigned) {
        const e = entry(a.sectionId);
        if (a.subject && a.subject.trim()) e.names.push(a.subject.trim());
        else e.anySubject = true;
      }
      for (const s of scheduled) {
        const e = entry(s.sectionTimetable.sectionId);
        e.names.push(s.subject.nameEn, s.subject.nameAr);
      }
      for (const e of out.values()) e.names = [...new Set(e.names)];
      return out;
    });
  }

  /**
   * For a restricted teacher: 403 unless every student is in one of their classes AND they teach
   * `subject` in that student's class. Keeps one teacher from overwriting another's grades.
   */
  async assertGradeWrite(studentIds: string[], subject: string): Promise<void> {
    const scope = await this.scope();
    if (!scope) return;
    if (!scope.teacher) throw new ForbiddenException(NOT_YOUR_CLASS);
    await this.assertStudents(studentIds, undefined, 'write');
    const teacher = await this.currentTeacher();
    if (!teacher) throw new ForbiddenException(NOT_YOUR_CLASS);
    const unique = [...new Set(studentIds)];
    const rows = await this.run((tx) =>
      tx.student.findMany({ where: { id: { in: unique } }, select: { sectionId: true } }),
    );
    if (rows.some((r) => !r.sectionId)) throw new ForbiddenException(NOT_YOUR_CLASS);
    const sectionIds = [...new Set(rows.map((r) => r.sectionId).filter((x): x is string => !!x))];
    const subjects = await this.subjectsBySection(teacher.id, sectionIds);
    for (const id of sectionIds) {
      if (!subjectAllowed(subjects.get(id), subject))
        throw new ForbiddenException(NOT_YOUR_SUBJECT);
    }
  }
}
