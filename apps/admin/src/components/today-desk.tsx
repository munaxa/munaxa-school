'use client';

import type { Route } from 'next';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Button, Skeleton, cn } from '@munaxa/ui';
import { useI18n } from '@/components/i18n-provider';
import { usePrincipal } from '@/components/shell';
import { StatLead } from '@/components/stat-board';
import { dashboardApi, type PersonName, type TodayDesk, type TodayTask } from '@/lib/dashboard';
import { shortDate } from '@/lib/table-format';

type Translate = (k: string) => string;

/**
 * The Today desk (owner pick, 28 Dec 2026): the home page lists what needs the person today, each
 * line with one button, beside the school day. Every number is a count of records School already
 * keeps; the server sends only the lines the person may open. "Later" hides a line until tomorrow
 * on this device only — it changes nothing for anyone else.
 */
export function TodayDeskHome() {
  const { t, locale } = useI18n();
  const principal = usePrincipal();
  const [desk, setDesk] = useState<TodayDesk | null>(null);
  const [failed, setFailed] = useState(false);
  const [later, setLater] = useState<string[]>([]);
  const [showLater, setShowLater] = useState(false);

  const load = useCallback(async () => {
    try {
      setFailed(false);
      setDesk(await dashboardApi.today());
    } catch {
      setFailed(true);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const laterKey = desk ? `munaxa.school.later.${principal.userId}.${desk.date}` : null;
  useEffect(() => {
    if (!laterKey) return;
    try {
      setLater(JSON.parse(localStorage.getItem(laterKey) ?? '[]') as string[]);
    } catch {
      setLater([]);
    }
  }, [laterKey]);
  const putOff = (kind: string) => {
    const next = [...new Set([...later, kind])];
    setLater(next);
    if (laterKey) localStorage.setItem(laterKey, JSON.stringify(next));
  };

  const tasks = desk?.tasks ?? [];
  const shown = showLater ? tasks : tasks.filter((x) => !later.includes(x.kind));
  const hidden = tasks.length - tasks.filter((x) => !later.includes(x.kind)).length;
  const open = tasks.length - hidden;

  const person = locale === 'ar' ? principal.profile?.nameAr : principal.profile?.nameEn;
  const firstName = person?.trim().split(/\s+/)[0];
  const greeting = t(`dashboard.${greetingFor(new Date())}`);
  const heading = !desk
    ? greeting
    : `${firstName ? `${greeting}, ${firstName}. ` : `${greeting}. `}${
        open === 0
          ? t('dashboard.todayDesk.titleNone')
          : open === 1
            ? t('dashboard.todayDesk.title_one')
            : t('dashboard.todayDesk.title_other').replace('{n}', fmt(open, locale))
      }`;
  const dateLabel = new Intl.DateTimeFormat(locale === 'ar' ? 'ar-JO' : 'en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: desk?.timeZone,
  }).format(new Date());

  const openSearch = () =>
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true }));

  return (
    <div className="grid w-full gap-6 xl:grid-cols-[minmax(0,1fr)_24rem]">
      <div className="min-w-0 space-y-4">
        <div>
          <h1 className="font-display text-primary-900 dark:text-foreground text-3xl font-semibold tracking-tight">
            {heading}
          </h1>
          <p className="text-muted-foreground mt-1 text-[15px]">{dateLabel}</p>
        </div>

        <button
          type="button"
          onClick={openSearch}
          className="border-border bg-card text-muted-foreground hover:bg-accent flex h-12 w-full items-center gap-3 rounded-xl border px-4 text-start text-[15px] transition-colors"
        >
          <span aria-hidden>⌕</span>
          <span className="flex-1 truncate">{t('dashboard.todayDesk.search')}</span>
          <kbd className="border-border hidden rounded border px-1.5 font-mono text-xs sm:inline">
            Ctrl K
          </kbd>
        </button>

        {failed && !desk ? (
          <div className="school-panel bg-card flex items-center justify-between gap-4 p-6">
            <span>{t('dashboard.overviewUnavailable')}</span>
            <Button variant="outline" size="sm" onClick={() => void load()}>
              {t('common.retry')}
            </Button>
          </div>
        ) : !desk ? (
          <div className="school-panel bg-card space-y-3 p-4">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-14 w-full" />
            ))}
          </div>
        ) : (
          <section className="school-panel bg-card overflow-hidden" aria-label={heading}>
            {shown.length === 0 ? (
              <p className="text-muted-foreground p-6 text-[15px]">
                {t('dashboard.todayDesk.allDone')}
              </p>
            ) : (
              <ul className="divide-border divide-y">
                {shown.map((task) => (
                  <TaskLine
                    key={task.kind}
                    task={task}
                    t={t}
                    locale={locale}
                    putOff={later.includes(task.kind) ? undefined : () => putOff(task.kind)}
                  />
                ))}
              </ul>
            )}
            {hidden > 0 && !showLater ? (
              <div className="border-border text-muted-foreground flex items-center gap-3 border-t px-5 py-3 text-sm">
                {t('dashboard.todayDesk.laterHidden').replace('{n}', fmt(hidden, locale))}
                <button
                  type="button"
                  className="text-primary-700 dark:text-primary-300 font-semibold"
                  onClick={() => setShowLater(true)}
                >
                  {t('dashboard.todayDesk.showAll')}
                </button>
              </div>
            ) : null}
          </section>
        )}
      </div>

      <aside className="min-w-0 space-y-4">
        {desk?.studentsToday ? (
          <StatLead
            className="h-auto min-h-0"
            value={`${fmt(desk.studentsToday.atSchool, locale)} / ${fmt(desk.studentsToday.students, locale)}`}
            label={t('dashboard.todayDesk.atSchool')}
            hint={
              desk.studentsToday.marked === 0
                ? t('dashboard.todayDesk.notMarked')
                : t('dashboard.todayDesk.markedSoFar')
                    .replace('{n}', fmt(desk.studentsToday.marked, locale))
                    .replace('{total}', fmt(desk.studentsToday.students, locale))
            }
          />
        ) : null}
        {desk ? <SchoolDay desk={desk} t={t} locale={locale} /> : null}
      </aside>
    </div>
  );
}

/** One line: a count, what it is, a short second line, its button and "Later". */
function TaskLine({
  task,
  t,
  locale,
  putOff,
}: {
  task: TodayTask;
  t: Translate;
  locale: string;
  putOff: (() => void) | undefined;
}) {
  const view = describe(task, t, locale);
  return (
    <li className="flex flex-wrap items-center gap-4 px-5 py-4 md:flex-nowrap">
      <span
        aria-hidden
        className={cn(
          'font-display grid size-11 shrink-0 place-items-center rounded-xl text-base font-bold tabular-nums',
          view.tone === 'danger' && 'bg-destructive/10 text-destructive-strong',
          view.tone === 'warning' && 'bg-warning/15 text-warning-strong',
          !view.tone && 'bg-primary-100 text-primary-800 dark:bg-primary-900 dark:text-primary-100',
        )}
      >
        {fmt(task.count, locale)}
      </span>
      <span className="flex min-w-[12rem] flex-1 flex-col md:min-w-0">
        <span className="text-[15.5px] font-semibold">{view.title}</span>
        {view.hint ? (
          <span className="text-muted-foreground text-[13.5px]">{view.hint}</span>
        ) : null}
      </span>
      <span className="ms-auto flex shrink-0 items-center gap-2">
        <Link
          href={view.href}
          className="bg-primary-800 hover:bg-primary-900 rounded-lg px-4 py-2 text-sm font-semibold text-white"
        >
          {view.action}
        </Link>
        {putOff ? (
          <button
            type="button"
            onClick={putOff}
            className="border-border text-primary-800 dark:text-primary-200 hover:bg-accent rounded-lg border bg-transparent px-4 py-2 text-sm font-semibold"
          >
            {t('dashboard.todayDesk.later')}
          </button>
        ) : null}
      </span>
    </li>
  );
}

export interface TaskView {
  title: string;
  hint?: string;
  action: string;
  href: Route;
  tone?: 'danger' | 'warning';
}

export function describe(task: TodayTask, t: Translate, locale: string): TaskView {
  const n = fmt(task.count, locale);
  const plural = (key: string) =>
    task.count === 1
      ? t(`dashboard.todayDesk.${key}_one`)
      : t(`dashboard.todayDesk.${key}_other`).replace('{n}', n);
  const names = (list: PersonName[]) =>
    list
      .map((p) => (locale === 'ar' ? p.ar || p.en : p.en || p.ar))
      .join(locale === 'ar' ? '، ' : ', ');
  const day = (iso: string) => shortDate(iso, locale);
  switch (task.kind) {
    case 'absentStudents':
      return {
        title: plural('absent'),
        hint:
          task.heldForOffice > 0
            ? t('dashboard.todayDesk.absentHeld').replace('{n}', fmt(task.heldForOffice, locale))
            : t('dashboard.todayDesk.absentHint'),
        action: t('dashboard.todayDesk.openAttendance'),
        href: '/attendance',
        tone: 'danger',
      };
    case 'staffLeave':
      return {
        title: plural('leave'),
        hint: `${names(task.names)} · ${t('dashboard.todayDesk.since').replace('{date}', day(task.oldest))}`,
        action: t('dashboard.todayDesk.review'),
        href: '/people/leave',
        tone: 'warning',
      };
    case 'feeApprovals':
      return {
        title: plural('fees'),
        hint: t('dashboard.todayDesk.oldestFrom').replace('{date}', day(task.oldest)),
        action: t('dashboard.todayDesk.review'),
        href: '/admissions/approvals',
      };
    case 'lateFees':
      return {
        title: plural('lateFees'),
        hint: t('dashboard.todayDesk.oldestDue').replace('{date}', day(task.oldestDue)),
        action: t('dashboard.todayDesk.openList'),
        href: '/finance/collections',
        tone: 'danger',
      };
    case 'staffDocuments':
      return {
        title: plural('documents'),
        hint: task.first
          .map((d) =>
            t('dashboard.todayDesk.docOn')
              .replace('{name}', names([d.name]))
              .replace('{date}', day(d.date)),
          )
          .join(locale === 'ar' ? '، ' : ', '),
        action: t('dashboard.todayDesk.open'),
        href: '/people/employees',
        tone: 'warning',
      };
    case 'staffCorrections':
      return {
        title: plural('corrections'),
        hint: names(task.names),
        action: t('dashboard.todayDesk.review'),
        href: '/people/attendance-ops',
      };
    case 'busesOverCapacity':
      return {
        title: plural('buses'),
        hint: task.routes
          .map((r) =>
            t('dashboard.todayDesk.routeOver')
              .replace('{name}', r.name)
              .replace('{n}', fmt(r.over, locale)),
          )
          .join(locale === 'ar' ? '، ' : ', '),
        action: t('dashboard.todayDesk.openTransport'),
        href: '/fleet',
      };
  }
}

interface DayStep {
  key: string;
  title: string;
  hint?: string;
  start: number;
  end: number;
}

/** The school day as a timeline, from Settings > Class times, with the current part marked. */
function SchoolDay({ desk, t, locale }: { desk: TodayDesk; t: Translate; locale: string }) {
  const nowMin = useNowMinutes(desk.timeZone);
  const steps = useMemo<DayStep[]>(() => {
    const day = desk.schoolDay;
    if (!day) return [];
    const out: DayStep[] = [];
    if (desk.busesToday && desk.busesToday.buses > 0) {
      const b = desk.busesToday;
      const first = day.classes[0];
      out.push({
        key: 'buses',
        title: t('dashboard.todayDesk.morningBuses'),
        hint: [
          t('dashboard.todayDesk.busesDone')
            .replace('{n}', fmt(b.morningEnded, locale))
            .replace('{total}', fmt(b.buses, locale)),
          b.morningRunning > 0
            ? t('dashboard.todayDesk.busesRunning').replace('{n}', fmt(b.morningRunning, locale))
            : null,
        ]
          .filter(Boolean)
          .join(' · '),
        start: -1,
        end: first ? toMin(first.startTime) : -1,
      });
    }
    // Classes between two breaks are one step ("Classes 1 to 3"), so the list stays short.
    let run: typeof day.classes = [];
    const flush = () => {
      if (run.length === 0) return;
      const a = run[0]!;
      const b = run[run.length - 1]!;
      out.push({
        key: `c${a.classNumber}`,
        title:
          run.length === 1
            ? t('dashboard.todayDesk.classN').replace('{n}', fmt(a.classNumber, locale))
            : t('dashboard.todayDesk.classesRange')
                .replace('{a}', fmt(a.classNumber, locale))
                .replace('{b}', fmt(b.classNumber, locale)),
        start: toMin(a.startTime),
        end: toMin(b.endTime),
      });
      run = [];
    };
    for (const c of day.classes) {
      run.push(c);
      const br = day.breaks.find((x) => x.afterClass === c.classNumber);
      if (br) {
        flush();
        out.push({
          key: `b${br.afterClass}`,
          title:
            br.kind === 'LUNCH' ? t('dashboard.todayDesk.lunch') : t('dashboard.todayDesk.break'),
          start: toMin(br.startTime),
          end: toMin(br.endTime),
        });
      }
    }
    flush();
    // While a run of classes is on, say which class it is.
    return out.map((s) => {
      if (!s.key.startsWith('c') || nowMin < s.start || nowMin >= s.end) return s;
      const current = day.classes.find(
        (c) => nowMin >= toMin(c.startTime) && nowMin < toMin(c.endTime),
      );
      return current
        ? {
            ...s,
            hint: `${t('dashboard.todayDesk.classN').replace('{n}', fmt(current.classNumber, locale))} · ${t('dashboard.todayDesk.now')}`,
          }
        : s;
    });
  }, [desk, t, locale, nowMin]);

  return (
    <section>
      <h2 className="font-display text-primary-900 dark:text-foreground mb-3 text-lg font-semibold">
        {t('dashboard.todayDesk.schoolDay')}
      </h2>
      <div className="school-panel bg-card p-5">
        {steps.length === 0 ? (
          <div className="flex flex-col items-start gap-3">
            <p className="text-muted-foreground text-[15px]">
              {t('dashboard.todayDesk.noClassTimes')}
            </p>
            <Link
              href={'/settings/class-times'}
              className="text-primary-700 dark:text-primary-300 text-sm font-semibold"
            >
              {t('dashboard.todayDesk.setClassTimes')}
            </Link>
          </div>
        ) : (
          <ol className="relative space-y-4 ps-6">
            <span
              aria-hidden
              className="bg-primary-200 dark:bg-primary-800 absolute start-[7px] top-2 bottom-2 w-0.5"
            />
            {steps.map((s) => {
              const done = s.end >= 0 && nowMin >= s.end;
              const now = !done && nowMin >= s.start;
              return (
                <li key={s.key} className={cn('relative', done && 'text-muted-foreground')}>
                  <span
                    aria-hidden
                    className={cn(
                      'absolute -start-6 top-1 size-3.5 rounded-full border-2',
                      now
                        ? 'border-primary-800 bg-primary-800 ring-primary-100 dark:border-primary-300 dark:bg-primary-300 dark:ring-primary-900 ring-4'
                        : 'border-primary-400 bg-card',
                    )}
                  />
                  <span
                    className={cn(
                      'block text-[15px] font-semibold',
                      now && 'text-primary-800 dark:text-primary-200',
                    )}
                  >
                    {s.title}
                  </span>
                  <span className="text-muted-foreground block text-[13px]">
                    {s.start >= 0 ? (
                      <bdi>
                        {fromMin(s.start)} – {fromMin(s.end)}
                      </bdi>
                    ) : null}
                    {s.start >= 0 && s.hint ? ' · ' : null}
                    {s.hint}
                  </span>
                </li>
              );
            })}
          </ol>
        )}
      </div>
    </section>
  );
}

/** Minutes since midnight now, in the school's time zone; refreshed every minute. */
function useNowMinutes(timeZone: string): number {
  const read = useCallback(() => {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone,
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(new Date());
    const h = Number(parts.find((p) => p.type === 'hour')?.value ?? 0);
    const m = Number(parts.find((p) => p.type === 'minute')?.value ?? 0);
    return h * 60 + m;
  }, [timeZone]);
  const [now, setNow] = useState(read);
  useEffect(() => {
    setNow(read());
    const id = window.setInterval(() => setNow(read()), 60_000);
    return () => window.clearInterval(id);
  }, [read]);
  return now;
}

function toMin(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
}

function fromMin(total: number): string {
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

export function fmt(n: number, locale: string): string {
  return new Intl.NumberFormat(locale === 'ar' ? 'ar-JO' : 'en-GB').format(n);
}

function greetingFor(d: Date): 'greetingMorning' | 'greetingAfternoon' | 'greetingEvening' {
  const h = d.getHours();
  return h < 12 ? 'greetingMorning' : h < 18 ? 'greetingAfternoon' : 'greetingEvening';
}
