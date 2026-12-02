'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Badge, EmptyState, PageHeader, Skeleton } from '@munaxa/ui';
import { Shell } from '@/components/shell';
import { useI18n } from '@/components/i18n-provider';
import { StatTile, TileIcon } from '@/components/classroom';
import {
  ApiError,
  classroomApi,
  className,
  type ClassOverview,
  type TeacherClass,
} from '@/lib/classroom';

interface Row {
  cls: TeacherClass;
  overview: ClassOverview | null;
}

/** My classes: every class the signed-in teacher teaches, with its numbers at a glance. */
export default function ClassesPage() {
  const { t } = useI18n();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState<'noTeacher' | 'failed' | null>(null);

  useEffect(() => {
    let cancelled = false;
    classroomApi
      .classes()
      .then(async (classes) => {
        const overviews = await Promise.all(
          classes.map((c) => classroomApi.overview(c.sectionId).catch(() => null)),
        );
        if (!cancelled) setRows(classes.map((cls, i) => ({ cls, overview: overviews[i] ?? null })));
      })
      .catch((e: unknown) => {
        if (!cancelled)
          setError(e instanceof ApiError && e.status === 403 ? 'noTeacher' : 'failed');
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <Shell>
      <div className="mx-auto max-w-6xl space-y-6">
        <PageHeader title={t('classroom.title')} description={t('classroom.subtitle')} />
        {error ? (
          <EmptyState
            title={error === 'noTeacher' ? t('classroom.noTeacher') : t('classroom.loadFailed')}
          />
        ) : rows === null ? (
          <Loading />
        ) : rows.length === 0 ? (
          <EmptyState title={t('classroom.noClasses')} />
        ) : (
          <ClassesView rows={rows} />
        )}
      </div>
    </Shell>
  );
}

function Loading() {
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {[0, 1, 2, 3].map((i) => (
        <Skeleton key={i} className="h-32 rounded-[1.25rem]" />
      ))}
    </div>
  );
}

function average(values: Array<number | null | undefined>): number | null {
  const nums = values.filter((v): v is number => typeof v === 'number');
  return nums.length ? Math.round((nums.reduce((a, b) => a + b, 0) / nums.length) * 10) / 10 : null;
}

function ClassesView({ rows }: { rows: Row[] }) {
  const { t, locale } = useI18n();
  const students = rows.reduce((n, r) => n + (r.overview?.studentCount ?? r.cls.studentCount), 0);
  const missing = rows.reduce((n, r) => n + (r.overview?.missingHandIns ?? 0), 0);
  return (
    <>
      <section className="school-stagger grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatTile
          tone="teal"
          label={t('classroom.classes')}
          value={rows.length}
          icon={<TileIcon name="classes" />}
        />
        <StatTile
          tone="sky"
          label={t('classroom.students')}
          value={students}
          icon={<TileIcon name="students" />}
        />
        <StatTile
          tone="sand"
          label={t('classroom.attendance')}
          value={average(rows.map((r) => r.overview?.attendanceRate))}
          suffix="%"
          decimals={1}
          hint={t('classroom.attendanceHint')}
          empty={t('classroom.notYet')}
          icon={<TileIcon name="attendance" />}
        />
        <StatTile
          tone="rose"
          label={t('classroom.missing')}
          value={missing}
          hint={t('classroom.missingHint')}
          icon={<TileIcon name="missing" />}
        />
      </section>

      <section className="school-stagger grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {rows.map(({ cls, overview }) => (
          <Link
            key={cls.sectionId}
            href={`/classes/${cls.sectionId}` as never}
            className="school-card school-lift bg-card text-card-foreground focus-visible:ring-ring block border p-5 outline-none focus-visible:ring-2"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="font-display text-lg font-semibold">{className(cls, locale)}</p>
                <p className="text-muted-foreground text-sm">
                  {cls.anySubject ? t('classroom.allSubjects') : cls.subjects.join(' · ')}
                </p>
              </div>
              <span className="bg-primary text-primary-foreground grid size-10 shrink-0 place-items-center rounded-full text-sm font-semibold">
                {cls.sectionName.slice(0, 2).toUpperCase()}
              </span>
            </div>
            <dl className="mt-5 grid grid-cols-3 gap-3 text-sm">
              <Figure
                label={t('classroom.students')}
                value={String(overview?.studentCount ?? cls.studentCount)}
              />
              <Figure
                label={t('classroom.attendance')}
                value={overview?.attendanceRate != null ? `${overview.attendanceRate}%` : '-'}
              />
              <Figure
                label={t('classroom.average')}
                value={overview?.averagePercent != null ? `${overview.averagePercent}%` : '-'}
              />
            </dl>
            {overview && overview.missingHandIns > 0 ? (
              <Badge tone="danger" className="mt-4">
                {overview.missingHandIns} · {t('classroom.missing')}
              </Badge>
            ) : null}
          </Link>
        ))}
      </section>
    </>
  );
}

function Figure({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-muted-foreground text-xs">{label}</dt>
      <dd className="font-display text-base font-semibold tabular-nums">{value}</dd>
    </div>
  );
}
