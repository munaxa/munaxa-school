'use client';

import { authFetch } from './auth';

// Exams per grade (owner, 26 Dec 2026). Mirrors apps/api/src/academics/exams.

export type ExamKind = 'FIRST_MONTH' | 'SECOND_MONTH' | 'PARTICIPATION' | 'FINAL';

/** In the order a semester runs. */
export const EXAM_KINDS: ExamKind[] = ['FIRST_MONTH', 'SECOND_MONTH', 'PARTICIPATION', 'FINAL'];

/** i18n key of each exam's name. */
export const EXAM_LABEL_KEY: Record<ExamKind, string> = {
  FIRST_MONTH: 'examSetup.firstMonth',
  SECOND_MONTH: 'examSetup.secondMonth',
  PARTICIPATION: 'examSetup.participation',
  FINAL: 'examSetup.final',
};

export interface ExamSetting {
  kind: ExamKind;
  enabled: boolean;
  maxMark: number;
}

export interface GradeExamSetup {
  id: string;
  nameEn: string;
  nameAr: string;
  level: number;
  setUp: boolean;
  exams: ExamSetting[];
}

async function json<T>(res: Response): Promise<T> {
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { message?: string | string[] };
    const message = Array.isArray(body.message) ? body.message.join(', ') : body.message;
    throw new Error(message ?? `Request failed (${res.status})`);
  }
  return (await res.json()) as T;
}

export const examsApi = {
  list: (campusId: string) =>
    authFetch(`/exam-setup?campusId=${encodeURIComponent(campusId)}`).then((r) =>
      json<{ grades: GradeExamSetup[] }>(r),
    ),
  save: (grades: Array<{ gradeId: string; exams: ExamSetting[] }>) =>
    authFetch('/exam-setup', { method: 'PUT', body: JSON.stringify({ grades }) }).then((r) =>
      json<{ saved: number }>(r),
    ),
};
