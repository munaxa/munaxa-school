'use client';

import { authFetch } from './auth';

// Class times per grade (owner, 26 Dec 2026). Mirrors apps/api/src/scheduling/class-times.

export type ClassBreakKind = 'BREAK' | 'LUNCH';

export interface ClassBreakRule {
  kind: ClassBreakKind;
  afterClass: number;
  minutes: number;
}

export interface ClassTimesInput {
  name: string;
  firstClassStart: string;
  classCount: number;
  classMinutes: number;
  minutesBetweenClasses: number;
  breaks: ClassBreakRule[];
  gradeIds: string[];
}

export interface ClassSlot {
  classNumber: number;
  startTime: string;
  endTime: string;
}

export interface BreakSlot {
  kind: ClassBreakKind;
  afterClass: number;
  startTime: string;
  endTime: string;
}

export interface ClassDay {
  classes: ClassSlot[];
  breaks: BreakSlot[];
}

export interface ClassTimes extends ClassTimesInput {
  id: string;
  campusId: string;
  day: ClassDay;
}

export interface ClassTimesGrade {
  id: string;
  nameEn: string;
  nameAr: string;
  level: number;
  classTimesId: string | null;
}

export interface ApplyResult {
  classes: number;
  toChange: number;
  outsideClassTimes: number;
  changed: number;
}

async function json<T>(res: Response): Promise<T> {
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { message?: string | string[] };
    const message = Array.isArray(body.message) ? body.message.join(', ') : body.message;
    throw new Error(message ?? `Request failed (${res.status})`);
  }
  return (await res.json()) as T;
}

export const classTimesApi = {
  list: (campusId: string) =>
    authFetch(`/schedule/class-times?campusId=${encodeURIComponent(campusId)}`).then((r) =>
      json<{ grades: ClassTimesGrade[]; classTimes: ClassTimes[] }>(r),
    ),
  create: (campusId: string, data: ClassTimesInput) =>
    authFetch('/schedule/class-times', {
      method: 'POST',
      body: JSON.stringify({ campusId, ...data }),
    }).then((r) => json<ClassTimes>(r)),
  update: (id: string, data: ClassTimesInput) =>
    authFetch(`/schedule/class-times/${id}`, { method: 'PUT', body: JSON.stringify(data) }).then(
      (r) => json<ClassTimes>(r),
    ),
  remove: async (id: string) => {
    const res = await authFetch(`/schedule/class-times/${id}`, { method: 'DELETE' });
    if (!res.ok && res.status !== 204) await json(res);
  },
  /** Count (confirm false) or make (confirm true) the changes to a classroom's draft timetable. */
  apply: (planId: string, sectionId: string, confirm: boolean) =>
    authFetch(`/schedule/plans/${planId}/apply-class-times`, {
      method: 'POST',
      body: JSON.stringify({ sectionId, confirm }),
    }).then((r) => json<ApplyResult>(r)),
};

function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
}

function toTime(total: number): string {
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

/**
 * The day a draft makes, for the live preview (the server builds the same day when it saves).
 * Returns null when the inputs cannot make a day yet.
 */
export function previewDay(input: ClassTimesInput): ClassDay | null {
  if (!/^\d{2}:\d{2}$/.test(input.firstClassStart)) return null;
  if (!(input.classCount >= 1 && input.classCount <= 16 && input.classMinutes >= 5)) return null;
  const byAfter = new Map(input.breaks.map((b) => [b.afterClass, b]));
  const classes: ClassSlot[] = [];
  const breaks: BreakSlot[] = [];
  let at = toMinutes(input.firstClassStart);
  for (let n = 1; n <= input.classCount; n += 1) {
    const end = at + input.classMinutes;
    if (end >= 24 * 60) return null;
    classes.push({ classNumber: n, startTime: toTime(at), endTime: toTime(end) });
    if (n === input.classCount) break;
    const brk = byAfter.get(n);
    if (brk && brk.minutes > 0) {
      breaks.push({
        kind: brk.kind,
        afterClass: n,
        startTime: toTime(end),
        endTime: toTime(end + brk.minutes),
      });
      at = end + brk.minutes;
    } else {
      at = end + Math.max(0, input.minutesBetweenClasses);
    }
  }
  return { classes, breaks };
}
