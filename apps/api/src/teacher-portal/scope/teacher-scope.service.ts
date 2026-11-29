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
];

export const NOT_YOUR_CLASS = 'This class is not one of yours';
export const NOT_YOUR_SUBJECT = 'You do not teach this subject in this class';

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
            sectionTimetable: { deletedAt: null, plan: { status: 'PUBLISHED', deletedAt: null } },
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

  /**
   * The sections the caller is limited to, or `null` when the caller is not restricted.
   * A teacher (Teacher profile, or teaching permissions) without school-wide permissions is
   * limited to their own classes; an unlinked teacher login gets an empty list.
   */
  async allowedSectionIds(): Promise<string[] | null> {
    if (this.isSchoolWide()) return null;
    const teacher = await this.currentTeacher();
    if (teacher) return this.sectionIdsForTeacher(teacher.id);
    const held = this.permissions();
    return TEACHING_PERMISSIONS.some((p) => held.includes(p)) ? [] : null;
  }

  /** 403 unless the caller may act on this section. */
  async assertSection(sectionId: string): Promise<void> {
    const allowed = await this.allowedSectionIds();
    if (allowed && !allowed.includes(sectionId)) throw new ForbiddenException(NOT_YOUR_CLASS);
  }

  /** 403 unless every student is currently in one of the caller's classes. */
  async assertStudents(studentIds: string[], sectionId?: string): Promise<void> {
    const allowed = await this.allowedSectionIds();
    if (!allowed) return;
    const unique = [...new Set(studentIds)];
    if (unique.length === 0) return;
    const sections = sectionId ? [sectionId] : allowed;
    if (sectionId && !allowed.includes(sectionId)) throw new ForbiddenException(NOT_YOUR_CLASS);
    const found = await this.run((tx) =>
      tx.student.count({
        where: { id: { in: unique }, deletedAt: null, sectionId: { in: sections } },
      }),
    );
    if (found !== unique.length) {
      throw new ForbiddenException('These students are not in your class');
    }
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
              plan: { status: 'PUBLISHED', deletedAt: null },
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
    const allowed = await this.allowedSectionIds();
    if (!allowed) return;
    await this.assertStudents(studentIds);
    const teacher = await this.currentTeacher();
    if (!teacher) throw new ForbiddenException(NOT_YOUR_CLASS);
    const unique = [...new Set(studentIds)];
    const rows = await this.run((tx) =>
      tx.student.findMany({ where: { id: { in: unique } }, select: { sectionId: true } }),
    );
    const sectionIds = [...new Set(rows.map((r) => r.sectionId).filter((x): x is string => !!x))];
    const subjects = await this.subjectsBySection(teacher.id, sectionIds);
    for (const id of sectionIds) {
      if (!subjectAllowed(subjects.get(id), subject))
        throw new ForbiddenException(NOT_YOUR_SUBJECT);
    }
  }
}
