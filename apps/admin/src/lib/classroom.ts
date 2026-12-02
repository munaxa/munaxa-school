'use client';

import { authFetch } from './auth';

/** A request failed; `status` lets a page tell "not a teacher" (403) from other failures. */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

async function json<T>(res: Response): Promise<T> {
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { message?: string | string[] };
    const message = Array.isArray(body.message) ? body.message.join(', ') : body.message;
    throw new ApiError(message ?? `Request failed (${res.status})`, res.status);
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

export interface TeacherClass {
  sectionId: string;
  sectionName: string;
  gradeId: string;
  gradeNameEn: string;
  gradeNameAr: string;
  gradeLevel: number;
  studentCount: number;
  subjects: string[];
  anySubject: boolean;
}

export interface ClassHomework {
  id: string;
  subject: string;
  title: string;
  dueDate: string;
}

export interface ClassOverview {
  sectionId: string;
  studentCount: number;
  attendanceRate: number | null;
  averagePercent: number | null;
  missingHandIns: number;
  upcomingHomework: ClassHomework[];
  recentMessages: Array<{ id: string; title: string; createdAt: string }>;
}

export interface ClassStudent {
  id: string;
  firstNameEn: string;
  lastNameEn: string;
  firstNameAr: string;
  lastNameAr: string;
  status: string;
}

export interface GradeRecordRow {
  studentId: string;
  subject: string;
  assessment: string;
  score: string | number;
  maxScore: string | number;
}

export interface LessonPlan {
  id: string;
  sectionId: string;
  subject: string;
  date: string;
  classNumber: number | null;
  title: string;
  objectives: string | null;
  notes: string | null;
}

export interface LessonPlanInput {
  sectionId: string;
  subject: string;
  date: string;
  classNumber?: number;
  title: string;
  objectives?: string;
  notes?: string;
}

export const classroomApi = {
  classes: () => authFetch('/teacher/classes').then((r) => json<TeacherClass[]>(r)),
  overview: (sectionId: string) =>
    authFetch(`/teacher/classes/${encodeURIComponent(sectionId)}/overview`).then((r) =>
      json<ClassOverview>(r),
    ),
  roster: (sectionId: string) =>
    authFetch(`/teacher/classes/${encodeURIComponent(sectionId)}/students`).then((r) =>
      json<ClassStudent[]>(r),
    ),
  grades: (sectionId: string) =>
    authFetch(`/teacher/classes/${encodeURIComponent(sectionId)}/grades`).then((r) =>
      json<{ students: ClassStudent[]; records: GradeRecordRow[] }>(r),
    ),
  lessonPlans: (from: string) =>
    authFetch(`/teacher/lesson-plans?from=${encodeURIComponent(from)}`).then((r) =>
      json<LessonPlan[]>(r),
    ),
  createLessonPlan: (data: LessonPlanInput) =>
    authFetch('/teacher/lesson-plans', { method: 'POST', body: JSON.stringify(data) }).then((r) =>
      json<LessonPlan>(r),
    ),
  updateLessonPlan: (
    id: string,
    data: Partial<Omit<LessonPlanInput, 'sectionId' | 'subject' | 'classNumber'>> & {
      classNumber?: number | null;
    },
  ) =>
    authFetch(`/teacher/lesson-plans/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    }).then((r) => json<LessonPlan>(r)),
  deleteLessonPlan: (id: string) =>
    authFetch(`/teacher/lesson-plans/${id}`, { method: 'DELETE' }).then((r) => json<void>(r)),
};

/** Fill `{name}` placeholders in a translated string. */
export function fill(text: string, values: Record<string, string | number>): string {
  return text.replace(/\{(\w+)\}/g, (_, k: string) => String(values[k] ?? `{${k}}`));
}

export function studentName(s: ClassStudent, locale: string): string {
  return locale === 'ar'
    ? `${s.firstNameAr} ${s.lastNameAr}`.trim()
    : `${s.firstNameEn} ${s.lastNameEn}`.trim();
}

export function className(c: TeacherClass, locale: string): string {
  return `${locale === 'ar' ? c.gradeNameAr : c.gradeNameEn} · ${c.sectionName}`;
}

/** Two-letter initials for an avatar. */
export function initials(s: ClassStudent, locale: string): string {
  const [first, last] =
    locale === 'ar' ? [s.firstNameAr, s.lastNameAr] : [s.firstNameEn, s.lastNameEn];
  return `${first.charAt(0)}${last.charAt(0)}`.toUpperCase();
}

/** A date-only value (YYYY-MM-DD or an ISO instant at 00:00 UTC) as "Mon 7 Dec", in the UI language. */
export function shortDay(iso: string, locale: string): string {
  const d = new Date(`${iso.slice(0, 10)}T00:00:00.000Z`);
  return new Intl.DateTimeFormat(locale === 'ar' ? 'ar-JO' : 'en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  }).format(d);
}
