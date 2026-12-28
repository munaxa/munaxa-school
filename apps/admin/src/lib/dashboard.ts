'use client';

import { authFetch } from './auth';

export interface DashboardOverview {
  students: number;
  staff: number;
  attendanceToday: {
    present: number;
    late: number;
    absent: number;
    excused: number;
    total: number;
  };
  /** Financial figures — `null` when the signed-in user lacks `finance:read` (server-gated). */
  finance: {
    billed: string;
    discounts: string;
    paid: string;
    outstanding: string;
    overdue: string;
    collectedThisMonth: string;
  } | null;
  /** e-Invoice status counts — `null` when the user lacks `finance:read`. */
  einvoice: { accepted: number; pending: number; rejected: number } | null;
  /** Daily student-attendance rate for the last 7 days (oldest first). */
  attendanceTrend: Array<{
    date: string;
    present: number;
    late: number;
    absent: number;
    excused: number;
    total: number;
    rate: number | null;
  }>;
  /** Active student headcount per grade level (ascending). */
  studentsByGrade: Array<{ level: number; nameEn: string; nameAr: string; students: number }>;
  /** Month-to-date movement, for KPI deltas. */
  deltas: { studentsThisMonth: number; staffThisMonth: number };
  /** New-record counts per month for the last 6 months (oldest first). */
  sparklines: { students: number[]; staff: number[] };
  recentActivity: Array<{
    action: string;
    entityType: string;
    entityId: string | null;
    actorName: string | null;
    actorUsername: string | null;
    actorRole: string | null;
    ip: string | null;
    at: string;
  }>;
}

/** A person's name in both languages (Today desk). */
export interface PersonName {
  en: string;
  ar: string;
}

/** One line on the Today desk; the server sends only lines the caller may open and has to do. */
export type TodayTask =
  | { kind: 'absentStudents'; count: number; heldForOffice: number }
  | { kind: 'staffLeave'; count: number; names: PersonName[]; oldest: string }
  | { kind: 'feeApprovals'; count: number; oldest: string }
  | { kind: 'lateFees'; count: number; oldestDue: string }
  | { kind: 'staffDocuments'; count: number; first: { name: PersonName; date: string }[] }
  | { kind: 'staffCorrections'; count: number; names: PersonName[] }
  | { kind: 'busesOverCapacity'; count: number; routes: { name: string; over: number }[] };

export interface TodayDesk {
  /** Today in the school's own time zone (YYYY-MM-DD). */
  date: string;
  timeZone: string;
  tasks: TodayTask[];
  studentsToday: { atSchool: number; marked: number; students: number } | null;
  schoolDay: {
    name: string;
    classes: Array<{ classNumber: number; startTime: string; endTime: string }>;
    breaks: Array<{
      kind: 'BREAK' | 'LUNCH';
      afterClass: number;
      startTime: string;
      endTime: string;
    }>;
  } | null;
  busesToday: { morningEnded: number; morningRunning: number; buses: number } | null;
}

export const dashboardApi = {
  today: () =>
    authFetch('/dashboard/today').then(async (r) => {
      if (!r.ok) throw new Error(`Request failed (${r.status})`);
      return (await r.json()) as TodayDesk;
    }),
  overview: () =>
    authFetch('/dashboard/overview').then(async (r) => {
      if (!r.ok) throw new Error(`Request failed (${r.status})`);
      return (await r.json()) as DashboardOverview;
    }),
  /** Audits a reveal of masked financial figures (requires finance:read server-side). */
  reveal: (scope: string) =>
    authFetch('/dashboard/reveal', { method: 'POST', body: JSON.stringify({ scope }) }).then(
      (r) => {
        if (!r.ok) throw new Error(`Request failed (${r.status})`);
        return r.json() as Promise<{ ok: boolean }>;
      },
    ),
};
