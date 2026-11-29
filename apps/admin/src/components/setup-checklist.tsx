'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Card, CardContent } from '@munaxa/ui';
import { authFetch } from '@/lib/auth';
import { useI18n } from './i18n-provider';

interface SetupStatus {
  schools: number;
  campuses: number;
  academicYears: number;
  activeYear: boolean;
  semesters: number;
  grades: number;
  classrooms: number;
  sections: number;
  subjects: number;
  fees: number;
  teachers: number;
  students: number;
}

interface Step {
  key: string;
  done: boolean;
  href: string;
}

/** The steps in the order they depend on each other (walkthrough H-5). */
function stepsOf(s: SetupStatus): Step[] {
  return [
    { key: 'school', done: s.schools > 0 && s.campuses > 0, href: '/structure/schools' },
    { key: 'year', done: s.academicYears > 0 && s.semesters > 0, href: '/structure/academic-year' },
    { key: 'grades', done: s.grades > 0 && s.sections > 0, href: '/structure/academic' },
    { key: 'subjects', done: s.subjects > 0, href: '/timetable/subjects' },
    { key: 'fees', done: s.fees > 0, href: '/finance/fee-config' },
    { key: 'activate', done: s.activeYear, href: '/structure/academic-year' },
    { key: 'staff', done: s.teachers > 0, href: '/people/employees' },
    { key: 'students', done: s.students > 0, href: '/admissions' },
  ];
}

/**
 * First-time setup on the dashboard, for whoever sets the school up: every step in order, which are
 * done, and a link to the next one. Hidden once everything is done.
 */
export function SetupChecklist() {
  const { t } = useI18n();
  const [status, setStatus] = useState<SetupStatus | null>(null);

  useEffect(() => {
    authFetch('/setup/status')
      .then((r) => (r.ok ? (r.json() as Promise<SetupStatus>) : null))
      .then(setStatus)
      .catch(() => setStatus(null));
  }, []);

  if (status === null) return null;
  const steps = stepsOf(status);
  const remaining = steps.filter((s) => !s.done).length;
  if (remaining === 0) return null;
  const next = steps.find((s) => !s.done);

  return (
    <Card id="setup">
      <CardContent className="space-y-4 pt-6">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-lg font-semibold">{t('setup.title')}</h2>
          <p className="text-sm text-muted-foreground">
            {steps.length - remaining} / {steps.length} {t('setup.done')}
          </p>
        </div>
        <ol className="grid gap-2 sm:grid-cols-2">
          {steps.map((step, i) => (
            <li key={step.key}>
              <Link
                href={step.href as never}
                className={`flex items-start gap-3 rounded-lg border p-3 text-sm transition-colors hover:bg-accent ${
                  step === next ? 'border-primary' : 'border-border'
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${
                    step.done ? 'bg-success text-white' : 'bg-muted text-muted-foreground'
                  }`}
                >
                  {step.done ? '✓' : i + 1}
                </span>
                <span className="min-w-0">
                  <span className="block font-medium">
                    {t(`setup.steps.${step.key}.title`)}
                    <span className="sr-only">
                      {' '}
                      · {step.done ? t('setup.stepDone') : t('setup.stepTodo')}
                    </span>
                  </span>
                  <span className="block text-xs text-muted-foreground">
                    {t(`setup.steps.${step.key}.hint`)}
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ol>
      </CardContent>
    </Card>
  );
}
