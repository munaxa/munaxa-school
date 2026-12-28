import { Injectable } from '@nestjs/common';
import type { EmploymentStatus } from '@prisma/client';
import { TenantRepository } from '../common/tenant.repository';
import { schoolToday } from '../attendance/students/absence-alert.service';
import { buildClassDay, parseBreaks, type ClassDay } from '../scheduling/class-times/class-times';

/** Days ahead within which an expiring staff document is listed on the Today desk. */
export const EXPIRY_DAYS_AHEAD = 30;
/** How many names a task shows under its title. */
const NAME_SAMPLE = 3;
/** People who are not (or no longer) on the staff: their documents need no renewing. */
const NOT_ON_STAFF = [
  'CANDIDATE',
  'INTERVIEW',
  'OFFER_SENT',
  'BACKGROUND_CHECK',
  'OFFER_ACCEPTED',
  'RETIRED',
  'RESIGNED',
  'TERMINATED',
  'ARCHIVED',
] as const satisfies readonly EmploymentStatus[];

/**
 * Which parts of the Today desk the caller may see. Each task is computed only when its flag is
 * set, so nothing a person may not open ever leaves the server.
 */
export interface TodayAccess {
  attendance: boolean; // attendance:read, school-wide callers only
  staffLeave: boolean; // staff-leave:approve
  feeApprovals: boolean; // finance:approve
  finance: boolean; // finance:read, school-wide callers only
  staffDocuments: boolean; // hr:document:read
  staffCorrections: boolean; // attendance-correction:approve
  transport: boolean; // bus:read, with bus tracking in the plan and switched on
}

export interface PersonName {
  en: string;
  ar: string;
}

/** One line on the Today desk. Only lines with something to do are returned. */
export type TodayTask =
  | { kind: 'absentStudents'; count: number; heldForOffice: number }
  | { kind: 'staffLeave'; count: number; names: PersonName[]; oldest: string }
  | { kind: 'feeApprovals'; count: number; oldest: string }
  | { kind: 'lateFees'; count: number; oldestDue: string }
  | { kind: 'staffDocuments'; count: number; first: { name: PersonName; date: string }[] }
  | { kind: 'staffCorrections'; count: number; names: PersonName[] }
  | { kind: 'busesOverCapacity'; count: number; routes: { name: string; over: number }[] };

export interface TodayDesk {
  /** Today's date in the school's own time zone (YYYY-MM-DD). */
  date: string;
  timeZone: string;
  tasks: TodayTask[];
  /** Students marked today (any status) and how many of them are at school. Null without attendance:read. */
  studentsToday: { atSchool: number; marked: number; students: number } | null;
  /** The school day from Settings > Class times (the times most grades use). Null when none are set. */
  schoolDay: (ClassDay & { name: string }) | null;
  /** Bus trips run today. Null without bus:read. */
  busesToday: { morningEnded: number; morningRunning: number; buses: number } | null;
}

const iso = (d: Date): string => d.toISOString().slice(0, 10);
const nameOf = (e: {
  firstNameEn: string;
  lastNameEn: string;
  firstNameAr: string;
  lastNameAr: string;
}): PersonName => ({
  en: `${e.firstNameEn} ${e.lastNameEn}`.trim(),
  ar: `${e.firstNameAr} ${e.lastNameAr}`.trim(),
});
const empNames = {
  select: { firstNameEn: true, lastNameEn: true, firstNameAr: true, lastNameAr: true },
} as const;

/**
 * Read-only figures for the admin "Today desk" home (owner pick, 28 Dec 2026): what needs the
 * person today, each with one action, plus how the school day is going. Everything is a count of
 * records School already keeps; nothing is invented or estimated.
 */
@Injectable()
export class TodayRepository extends TenantRepository {
  today(access: TodayAccess, now = new Date()): Promise<TodayDesk> {
    return this.run(async (tx) => {
      const school = await tx.school.findFirst({
        where: { deletedAt: null },
        select: { timezone: true },
        orderBy: { createdAt: 'asc' },
      });
      const timeZone = school?.timezone ?? 'Asia/Amman';
      const date = schoolToday(timeZone, now);
      const day = new Date(`${date}T00:00:00.000Z`);
      const expiryCutoff = new Date(day);
      expiryCutoff.setUTCDate(expiryCutoff.getUTCDate() + EXPIRY_DAYS_AHEAD);

      const tasks: TodayTask[] = [];
      let studentsToday: TodayDesk['studentsToday'] = null;
      let busesToday: TodayDesk['busesToday'] = null;

      if (access.attendance) {
        const [marks, held, students] = await Promise.all([
          // One row per student: a student counts as absent only when every mark today says so.
          tx.$queryRaw<Array<{ marked: number; atSchool: number; absent: number }>>`
            SELECT COUNT(*)::int AS marked,
                   COUNT(*) FILTER (WHERE s.here)::int AS "atSchool",
                   COUNT(*) FILTER (WHERE NOT s.here AND s.unexcused)::int AS absent
            FROM (
              SELECT "studentId",
                     bool_or(status IN ('PRESENT', 'LATE')) AS here,
                     bool_or(status = 'ABSENT') AS unexcused
              FROM "StudentAttendance"
              WHERE date = ${day}::date
              GROUP BY "studentId"
            ) s
          `,
          tx.studentAbsenceAlert.count({ where: { date: day, state: 'HELD_BUS' } }),
          tx.student.count({ where: { deletedAt: null } }),
        ]);
        const row = marks[0] ?? { marked: 0, atSchool: 0, absent: 0 };
        studentsToday = { atSchool: row.atSchool, marked: row.marked, students };
        if (row.absent > 0 || held > 0) {
          tasks.push({ kind: 'absentStudents', count: row.absent, heldForOffice: held });
        }
      }

      if (access.staffLeave) {
        const where = { status: 'PENDING' as const };
        const [count, first] = await Promise.all([
          tx.staffLeaveRequest.count({ where }),
          tx.staffLeaveRequest.findMany({
            where,
            orderBy: { createdAt: 'asc' },
            take: NAME_SAMPLE,
            select: { createdAt: true, employee: empNames },
          }),
        ]);
        if (count > 0) {
          tasks.push({
            kind: 'staffLeave',
            count,
            names: first.map((r) => nameOf(r.employee)),
            oldest: iso(first[0]!.createdAt),
          });
        }
      }

      if (access.feeApprovals) {
        const where = { status: 'PENDING' as const };
        const [count, oldest] = await Promise.all([
          tx.feeModificationApproval.count({ where }),
          tx.feeModificationApproval.findFirst({
            where,
            orderBy: { createdAt: 'asc' },
            select: { createdAt: true },
          }),
        ]);
        if (count > 0 && oldest) {
          tasks.push({ kind: 'feeApprovals', count, oldest: iso(oldest.createdAt) });
        }
      }

      if (access.finance) {
        // The same "overdue accounts" rule as Finance reports: families with an instalment past due.
        const [row] = await tx.$queryRaw<Array<{ families: number; oldest: Date | null }>>`
          SELECT COUNT(DISTINCT sfa."payerId")::int AS families, MIN(i."dueDate") AS oldest
          FROM "Installment" i
          JOIN "Charge" c ON c.id = i."chargeId"
          JOIN "StudentFinancialAccount" sfa ON sfa.id = c."accountId"
          WHERE i.status IN ('SCHEDULED', 'PARTIAL') AND i."dueDate" < ${day}::date
            AND sfa."payerId" IS NOT NULL
        `;
        if (row && row.families > 0 && row.oldest) {
          tasks.push({ kind: 'lateFees', count: row.families, oldestDue: iso(row.oldest) });
        }
      }

      if (access.staffDocuments) {
        // Latest versions only: a document replaced by a newer upload no longer needs renewing.
        const where = {
          deletedAt: null,
          supersededBy: { none: {} },
          expiryDate: { gte: day, lte: expiryCutoff },
          employee: { deletedAt: null, status: { notIn: [...NOT_ON_STAFF] } },
        };
        const [count, first] = await Promise.all([
          tx.employeeDocument.count({ where }),
          tx.employeeDocument.findMany({
            where,
            orderBy: { expiryDate: 'asc' },
            take: NAME_SAMPLE,
            select: { expiryDate: true, employee: empNames },
          }),
        ]);
        if (count > 0) {
          tasks.push({
            kind: 'staffDocuments',
            count,
            first: first.map((d) => ({ name: nameOf(d.employee), date: iso(d.expiryDate!) })),
          });
        }
      }

      if (access.staffCorrections) {
        const where = { status: 'PENDING' as const };
        const [count, first] = await Promise.all([
          tx.attendanceCorrectionRequest.count({ where }),
          tx.attendanceCorrectionRequest.findMany({
            where,
            orderBy: { createdAt: 'asc' },
            take: NAME_SAMPLE,
            select: { employee: empNames },
          }),
        ]);
        if (count > 0) {
          tasks.push({
            kind: 'staffCorrections',
            count,
            names: first.map((r) => nameOf(r.employee)),
          });
        }
      }

      if (access.transport) {
        // The Transport page's rule: a route is over capacity when more students ride it than the
        // seats of its buses add up to (routes without seat numbers are left out).
        const [over, trips, buses] = await Promise.all([
          tx.$queryRaw<Array<{ name: string; over: number }>>`
            SELECT r.name, (a.riders - b.seats)::int AS over
            FROM "BusRoute" r
            JOIN (SELECT "routeId", SUM(COALESCE(capacity, 0))::int AS seats
                  FROM "Bus" WHERE "deletedAt" IS NULL AND "routeId" IS NOT NULL
                  GROUP BY "routeId") b ON b."routeId" = r.id
            JOIN (SELECT "routeId", COUNT(*)::int AS riders
                  FROM "StudentBusAssignment" GROUP BY "routeId") a ON a."routeId" = r.id
            WHERE r."deletedAt" IS NULL AND b.seats > 0 AND a.riders > b.seats
            ORDER BY over DESC, r.name ASC
          `,
          tx.busTrip.findMany({
            where: { tripRound: 0, startedAt: { gte: new Date(day.getTime() - 14 * 3600_000) } },
            select: { busId: true, startedAt: true, endedAt: true },
          }),
          tx.bus.count({ where: { deletedAt: null } }),
        ]);
        // Trips started on today's school date (in the school's zone).
        const todays = trips.filter((t) => schoolToday(timeZone, t.startedAt) === date);
        const ended = new Set(todays.filter((t) => t.endedAt).map((t) => t.busId));
        const running = new Set(
          todays.filter((t) => !t.endedAt && !ended.has(t.busId)).map((t) => t.busId),
        );
        busesToday = { morningEnded: ended.size, morningRunning: running.size, buses };
        if (over.length > 0) {
          tasks.push({
            kind: 'busesOverCapacity',
            count: over.length,
            routes: over.slice(0, NAME_SAMPLE),
          });
        }
      }

      // The class times most grades follow; schools with one set of times simply get that one.
      const times = await tx.classTimes.findMany({
        select: {
          name: true,
          firstClassStart: true,
          classCount: true,
          classMinutes: true,
          minutesBetweenClasses: true,
          breaks: true,
          _count: { select: { grades: true } },
        },
      });
      times.sort((a, b) => b._count.grades - a._count.grades || a.name.localeCompare(b.name));
      const main = times[0];
      let schoolDay: TodayDesk['schoolDay'] = null;
      if (main) {
        try {
          schoolDay = {
            name: main.name,
            ...buildClassDay({
              firstClassStart: main.firstClassStart,
              classCount: main.classCount,
              classMinutes: main.classMinutes,
              minutesBetweenClasses: main.minutesBetweenClasses,
              breaks: parseBreaks(main.breaks),
            }),
          };
        } catch {
          schoolDay = null;
        }
      }

      return { date, timeZone, tasks, studentsToday, schoolDay, busesToday };
    });
  }
}
