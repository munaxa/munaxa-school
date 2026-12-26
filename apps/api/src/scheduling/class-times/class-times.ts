/**
 * Class times (owner, 26 Dec 2026): the school says when the first class starts, how many classes
 * a day and how long each one is, how many minutes pass between classes, and where the breaks go
 * (a short break or lunch, its length, and the class it comes after). Everything else — each
 * class's start and end, and each break's window — follows from that. Pure functions, no I/O.
 */
import { timeToMinutes } from '../engine/scheduling-engine';

export type ClassBreakKind = 'BREAK' | 'LUNCH';

export interface ClassBreakRule {
  kind: ClassBreakKind;
  /** The class number the break comes after (1 = after the first class). */
  afterClass: number;
  minutes: number;
}

export interface ClassTimesRule {
  firstClassStart: string; // "HH:MM"
  classCount: number;
  classMinutes: number;
  minutesBetweenClasses: number;
  breaks: ClassBreakRule[];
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

/** The most classes and the longest pieces a day can be built from. */
export const CLASS_TIMES_LIMITS = {
  maxClasses: 16,
  minClassMinutes: 5,
  maxClassMinutes: 240,
  maxBetweenMinutes: 60,
  minBreakMinutes: 5,
  maxBreakMinutes: 180,
} as const;

const DAY_END = 24 * 60;

export function minutesToTime(total: number): string {
  const h = Math.floor(total / 60);
  const m = total % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/**
 * Why a rule cannot make a school day, or null when it can. Messages are plain English for the
 * admin's toast.
 */
export function classTimesProblem(rule: ClassTimesRule): string | null {
  const L = CLASS_TIMES_LIMITS;
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(rule.firstClassStart))
    return 'The first class start must be a time like 08:00';
  if (!Number.isInteger(rule.classCount) || rule.classCount < 1 || rule.classCount > L.maxClasses)
    return `Classes a day must be between 1 and ${L.maxClasses}`;
  if (
    !Number.isInteger(rule.classMinutes) ||
    rule.classMinutes < L.minClassMinutes ||
    rule.classMinutes > L.maxClassMinutes
  )
    return `A class must last between ${L.minClassMinutes} and ${L.maxClassMinutes} minutes`;
  if (
    !Number.isInteger(rule.minutesBetweenClasses) ||
    rule.minutesBetweenClasses < 0 ||
    rule.minutesBetweenClasses > L.maxBetweenMinutes
  )
    return `Minutes between classes must be between 0 and ${L.maxBetweenMinutes}`;
  const seen = new Set<number>();
  for (const b of rule.breaks) {
    if (b.kind !== 'BREAK' && b.kind !== 'LUNCH') return 'A break is either a break or lunch';
    if (!Number.isInteger(b.afterClass) || b.afterClass < 1 || b.afterClass >= rule.classCount)
      return `A break must come after a class from 1 to ${rule.classCount - 1}`;
    if (seen.has(b.afterClass)) return `Only one break can come after class ${b.afterClass}`;
    seen.add(b.afterClass);
    if (
      !Number.isInteger(b.minutes) ||
      b.minutes < L.minBreakMinutes ||
      b.minutes > L.maxBreakMinutes
    )
      return `A break must last between ${L.minBreakMinutes} and ${L.maxBreakMinutes} minutes`;
  }
  if (dayEndMinutes(rule) > DAY_END - 1) return 'The school day must end before midnight';
  return null;
}

/** When the last class ends, in minutes after midnight (may pass midnight for a bad rule). */
function dayEndMinutes(rule: ClassTimesRule): number {
  const byAfter = new Map(rule.breaks.map((b) => [b.afterClass, b.minutes]));
  let gaps = 0;
  for (let n = 1; n < rule.classCount; n += 1) gaps += byAfter.get(n) ?? rule.minutesBetweenClasses;
  return timeToMinutes(rule.firstClassStart) + rule.classCount * rule.classMinutes + gaps;
}

/**
 * Every class and break of the day, in order. A break replaces the usual minutes between the two
 * classes it sits between. Call `classTimesProblem` first: this does not check the rule.
 */
export function buildClassDay(rule: ClassTimesRule): ClassDay {
  const byAfter = new Map(rule.breaks.map((b) => [b.afterClass, b]));
  const classes: ClassSlot[] = [];
  const breaks: BreakSlot[] = [];
  let at = timeToMinutes(rule.firstClassStart);
  for (let n = 1; n <= rule.classCount; n += 1) {
    const start = at;
    const end = start + rule.classMinutes;
    classes.push({ classNumber: n, startTime: minutesToTime(start), endTime: minutesToTime(end) });
    if (n === rule.classCount) break;
    const brk = byAfter.get(n);
    if (brk) {
      breaks.push({
        kind: brk.kind,
        afterClass: n,
        startTime: minutesToTime(end),
        endTime: minutesToTime(end + brk.minutes),
      });
      at = end + brk.minutes;
    } else {
      at = end + rule.minutesBetweenClasses;
    }
  }
  return { classes, breaks };
}

/**
 * The breaks of one real day of classes: a break after class N runs from when class N actually
 * ends to when class N+1 actually starts that day, so it always matches the classes shown — even
 * where a school kept times it typed by hand. A break whose two classes are not both there, or
 * that has no gap between them, is left out.
 */
export function breaksForDay(
  classes: { classNumber: number; startTime: string; endTime: string }[],
  rules: { kind: ClassBreakKind; afterClass: number }[],
): BreakSlot[] {
  const byNumber = new Map(classes.map((c) => [c.classNumber, c]));
  const out: BreakSlot[] = [];
  for (const r of [...rules].sort((a, b) => a.afterClass - b.afterClass)) {
    const before = byNumber.get(r.afterClass);
    const after = byNumber.get(r.afterClass + 1);
    if (!before || !after) continue;
    if (timeToMinutes(after.startTime) <= timeToMinutes(before.endTime)) continue;
    out.push({
      kind: r.kind,
      afterClass: r.afterClass,
      startTime: before.endTime,
      endTime: after.startTime,
    });
  }
  return out;
}

/** Read the stored JSON `breaks` column defensively (anything malformed is dropped). */
export function parseBreaks(value: unknown): ClassBreakRule[] {
  if (!Array.isArray(value)) return [];
  const out: ClassBreakRule[] = [];
  for (const v of value) {
    if (!v || typeof v !== 'object') continue;
    const o = v as Record<string, unknown>;
    if (
      (o.kind === 'BREAK' || o.kind === 'LUNCH') &&
      typeof o.afterClass === 'number' &&
      typeof o.minutes === 'number'
    ) {
      out.push({ kind: o.kind, afterClass: o.afterClass, minutes: o.minutes });
    }
  }
  return out;
}
