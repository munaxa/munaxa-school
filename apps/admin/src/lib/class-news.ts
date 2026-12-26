'use client';

import { authFetch } from './auth';

export interface ClassDayEntry {
  id: string;
  subject: string;
  text: string;
}

/** What one class studied on one day, as the office wrote it. */
export interface ClassDay {
  id: string;
  sectionId: string;
  date: string;
  noteToParents: string | null;
  sentAt: string | null;
  entries: ClassDayEntry[];
  section: { id: string; name: string; grade: { id: string; nameEn: string; nameAr: string } };
}

export interface ClassDayInput {
  date: string;
  sectionIds: string[];
  entries: Array<{ subject: string; text: string }>;
  noteToParents?: string;
  send?: boolean;
}

export interface ExamEntry {
  id: string;
  date: string;
  subject: string;
  material: string;
}

/** A grade's exam timetable. Students and parents see it once published. */
export interface ExamSchedule {
  id: string;
  gradeId: string;
  title: string;
  publishedAt: string | null;
  entries: ExamEntry[];
  grade: { id: string; nameEn: string; nameAr: string };
}

export interface ExamScheduleInput {
  gradeId: string;
  title: string;
  entries: Array<{ date: string; subject: string; material: string }>;
}

async function json<T>(res: Response): Promise<T> {
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { message?: string | string[] };
    const message = Array.isArray(body.message) ? body.message.join(', ') : body.message;
    throw new Error(message ?? `Request failed (${res.status})`);
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

const send = <T>(path: string, method: string, body?: unknown) =>
  authFetch(path, { method, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) }).then(
    (r) => json<T>(r),
  );

export const classDaysApi = {
  list: (date: string, gradeId?: string) =>
    authFetch(
      `/class-days?date=${encodeURIComponent(date)}${gradeId ? `&gradeId=${encodeURIComponent(gradeId)}` : ''}`,
    ).then((r) => json<ClassDay[]>(r)),
  save: (input: ClassDayInput) => send<ClassDay[]>('/class-days', 'POST', input),
  remove: (id: string) => send<void>(`/class-days/${encodeURIComponent(id)}`, 'DELETE'),
};

export const examSchedulesApi = {
  list: (gradeId?: string) =>
    authFetch(`/exam-schedules${gradeId ? `?gradeId=${encodeURIComponent(gradeId)}` : ''}`).then(
      (r) => json<ExamSchedule[]>(r),
    ),
  create: (input: ExamScheduleInput) => send<ExamSchedule>('/exam-schedules', 'POST', input),
  update: (id: string, input: ExamScheduleInput) =>
    send<ExamSchedule>(`/exam-schedules/${encodeURIComponent(id)}`, 'PUT', input),
  publish: (id: string) =>
    send<ExamSchedule>(`/exam-schedules/${encodeURIComponent(id)}/publish`, 'POST'),
  remove: (id: string) => send<void>(`/exam-schedules/${encodeURIComponent(id)}`, 'DELETE'),
};
