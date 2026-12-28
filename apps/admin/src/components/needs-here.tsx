'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { cn } from '@munaxa/ui';
import { useI18n } from './i18n-provider';
import { describe, fmt } from './today-desk';
import { dashboardApi, type TodayTask } from '@/lib/dashboard';
import type { SectionKey } from '@/lib/sections';

/** Which home-page lines belong to which section. */
const KINDS: Partial<Record<SectionKey, TodayTask['kind'][]>> = {
  students: ['absentStudents'],
  hr: ['staffLeave', 'staffDocuments', 'staffCorrections'],
  finance: ['lateFees', 'feeApprovals'],
  admissions: ['feeApprovals'],
  services: ['busesOverCapacity'],
};

/** One fetch per page load is enough: the lines change slowly and every link reloads them. */
let cache: Promise<TodayTask[]> | null = null;
function loadTasks(): Promise<TodayTask[]> {
  cache ??= dashboardApi
    .today()
    .then((d) => d.tasks)
    .catch(() => []);
  return cache;
}

/**
 * "Needs you here" (owner OK, 28 Dec 2026): the first tab of a section shows the home page's lines
 * that belong to it, each with its button. It reads the same server summary as the home page, so
 * a person sees only the lines they may open, and nothing when there is nothing to do.
 */
export function NeedsHere({ section }: { section: SectionKey }) {
  const { t, locale } = useI18n();
  const [tasks, setTasks] = useState<TodayTask[]>([]);
  const kinds = KINDS[section];

  useEffect(() => {
    if (!kinds) return;
    let live = true;
    void loadTasks().then((all) => {
      if (live) setTasks(all.filter((x) => kinds.includes(x.kind) && x.count > 0));
    });
    return () => {
      live = false;
    };
  }, [kinds]);

  if (!kinds || tasks.length === 0) return null;
  return (
    <ul className="school-needs" aria-label={t('dashboard.todayDesk.needsHere')}>
      {tasks.map((task) => {
        const view = describe(task, t, locale);
        return (
          <li key={task.kind}>
            <Link href={view.href} className="school-needs-item">
              <span
                className={cn(
                  'school-needs-count',
                  view.tone === 'danger' && 'is-danger',
                  view.tone === 'warning' && 'is-warning',
                )}
              >
                {fmt(task.count, locale)}
              </span>
              <span>{view.title}</span>
              <span className="school-needs-action">{view.action}</span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
