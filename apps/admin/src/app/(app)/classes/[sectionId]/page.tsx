'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import {
  Badge,
  buttonVariants,
  EmptyState,
  Skeleton,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@munaxa/ui';
import { Shell } from '@/components/shell';
import { useI18n } from '@/components/i18n-provider';
import { StatTile, TileIcon } from '@/components/classroom';
import {
  ApiError,
  classroomApi,
  className,
  initials,
  shortDay,
  studentName,
  type ClassOverview,
  type ClassStudent,
  type GradeRecordRow,
  type TeacherClass,
} from '@/lib/classroom';

type Tab = 'overview' | 'students' | 'grades';

/** One of the teacher's classes: overview, students and grades, with quick actions. */
export default function ClassPage() {
  const { sectionId } = useParams<{ sectionId: string }>();
  const { t, locale } = useI18n();
  const [cls, setCls] = useState<TeacherClass | null>(null);
  const [overview, setOverview] = useState<ClassOverview | null>(null);
  const [error, setError] = useState<'noTeacher' | 'failed' | null>(null);
  const [tab, setTab] = useState<Tab>('overview');

  useEffect(() => {
    let cancelled = false;
    Promise.all([classroomApi.classes(), classroomApi.overview(sectionId)])
      .then(([classes, ov]) => {
        if (cancelled) return;
        setCls(classes.find((c) => c.sectionId === sectionId) ?? null);
        setOverview(ov);
      })
      .catch((e: unknown) => {
        if (!cancelled)
          setError(e instanceof ApiError && e.status === 403 ? 'noTeacher' : 'failed');
      });
    return () => {
      cancelled = true;
    };
  }, [sectionId]);

  return (
    <Shell>
      <div className="mx-auto max-w-6xl space-y-6">
        <Link
          href="/classes"
          className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1 text-sm"
        >
          <span aria-hidden className="rtl:rotate-180">
            ←
          </span>
          {t('classroom.back')}
        </Link>
        {error ? (
          <EmptyState
            title={error === 'noTeacher' ? t('classroom.noTeacher') : t('classroom.loadFailed')}
          />
        ) : !overview ? (
          <Skeleton className="h-40 rounded-[1.25rem]" />
        ) : (
          <>
            <header className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <h1 className="font-display text-3xl font-semibold">
                  {cls ? className(cls, locale) : ''}
                </h1>
                {cls ? (
                  <p className="text-muted-foreground mt-1 text-sm">
                    {cls.anySubject ? t('classroom.allSubjects') : cls.subjects.join(' · ')}
                  </p>
                ) : null}
              </div>
              <div className="flex flex-wrap gap-2">
                <Link href="/academics" className={buttonVariants('outline', 'sm')}>
                  {t('classroom.setHomework')}
                </Link>
                <Link href="/communication" className={buttonVariants('outline', 'sm')}>
                  {t('classroom.announce')}
                </Link>
                <Link href="/attendance" className={buttonVariants('default', 'sm')}>
                  {t('classroom.register')}
                </Link>
              </div>
            </header>

            <section className="school-stagger grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <StatTile
                tone="teal"
                label={t('classroom.students')}
                value={overview.studentCount}
                icon={<TileIcon name="students" />}
              />
              <StatTile
                tone="sky"
                label={t('classroom.attendance')}
                value={overview.attendanceRate}
                suffix="%"
                decimals={1}
                hint={t('classroom.attendanceHint')}
                empty={t('classroom.notYet')}
                icon={<TileIcon name="attendance" />}
              />
              <StatTile
                tone="sand"
                label={t('classroom.average')}
                value={overview.averagePercent}
                suffix="%"
                decimals={1}
                hint={t('classroom.averageHint')}
                empty={t('classroom.notYet')}
                icon={<TileIcon name="average" />}
              />
              <StatTile
                tone="rose"
                label={t('classroom.missing')}
                value={overview.missingHandIns}
                hint={t('classroom.missingHint')}
                icon={<TileIcon name="missing" />}
              />
            </section>

            <Tabs value={tab} onValueChange={(v) => setTab(v as Tab)} className="space-y-4">
              <TabsList>
                <TabsTrigger value="overview">{t('classroom.tabs.overview')}</TabsTrigger>
                <TabsTrigger value="students">{t('classroom.tabs.students')}</TabsTrigger>
                <TabsTrigger value="grades">{t('classroom.tabs.grades')}</TabsTrigger>
              </TabsList>
              <TabsContent value="overview">
                <OverviewTab overview={overview} />
              </TabsContent>
              <TabsContent value="students">
                {tab === 'students' ? <StudentsTab sectionId={sectionId} /> : null}
              </TabsContent>
              <TabsContent value="grades">
                {tab === 'grades' ? <GradesTab sectionId={sectionId} /> : null}
              </TabsContent>
            </Tabs>
          </>
        )}
      </div>
    </Shell>
  );
}

function OverviewTab({ overview }: { overview: ClassOverview }) {
  const { t, locale } = useI18n();
  return (
    <div className="school-stagger grid gap-4 lg:grid-cols-2">
      <section className="school-card bg-card border p-5">
        <h2 className="font-display mb-3 font-semibold">{t('classroom.upcoming')}</h2>
        {overview.upcomingHomework.length === 0 ? (
          <p className="text-muted-foreground text-sm">{t('classroom.noUpcoming')}</p>
        ) : (
          <ul className="divide-y">
            {overview.upcomingHomework.map((h) => (
              <li key={h.id} className="flex items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p className="truncate font-medium">{h.title}</p>
                  <p className="text-muted-foreground text-xs">{h.subject}</p>
                </div>
                <Badge tone="muted">
                  {t('classroom.due')} {shortDay(h.dueDate, locale)}
                </Badge>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className="school-card bg-card border p-5">
        <h2 className="font-display mb-3 font-semibold">{t('classroom.messages')}</h2>
        {overview.recentMessages.length === 0 ? (
          <p className="text-muted-foreground text-sm">{t('classroom.noMessages')}</p>
        ) : (
          <ul className="divide-y">
            {overview.recentMessages.map((m) => (
              <li key={m.id} className="flex items-center justify-between gap-3 py-3">
                <p className="min-w-0 truncate font-medium">{m.title}</p>
                <span className="text-muted-foreground shrink-0 text-xs">
                  {shortDay(m.createdAt, locale)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function StudentsTab({ sectionId }: { sectionId: string }) {
  const { t, locale } = useI18n();
  const [students, setStudents] = useState<ClassStudent[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    classroomApi
      .roster(sectionId)
      .then(setStudents)
      .catch(() => setFailed(true));
  }, [sectionId]);
  if (failed) return <EmptyState title={t('classroom.loadFailed')} />;
  if (!students) return <Skeleton className="h-40 rounded-[1.25rem]" />;
  if (students.length === 0) return <EmptyState title={t('classroom.noStudents')} />;
  return (
    <div className="school-card bg-card overflow-hidden border">
      <Table>
        <THead>
          <TR>
            <TH>{t('classroom.name')}</TH>
            <TH>{t('classroom.status')}</TH>
          </TR>
        </THead>
        <TBody>
          {students.map((s) => (
            <TR key={s.id}>
              <TD>
                <span className="flex items-center gap-3">
                  <span className="bg-primary/10 text-primary grid size-8 shrink-0 place-items-center rounded-full text-xs font-semibold">
                    {initials(s, locale)}
                  </span>
                  {studentName(s, locale)}
                </span>
              </TD>
              <TD>
                <Badge tone={s.status === 'ACTIVE' ? 'success' : 'muted'}>{s.status}</Badge>
              </TD>
            </TR>
          ))}
        </TBody>
      </Table>
    </div>
  );
}

function GradesTab({ sectionId }: { sectionId: string }) {
  const { t, locale } = useI18n();
  const [data, setData] = useState<{ students: ClassStudent[]; records: GradeRecordRow[] } | null>(
    null,
  );
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    classroomApi
      .grades(sectionId)
      .then(setData)
      .catch(() => setFailed(true));
  }, [sectionId]);
  const rows = useMemo(() => {
    if (!data) return [];
    return data.students.map((s) => {
      const mine = data.records.filter((r) => r.studentId === s.id && Number(r.maxScore) > 0);
      const avg = mine.length
        ? mine.reduce((a, r) => a + (Number(r.score) / Number(r.maxScore)) * 100, 0) / mine.length
        : null;
      return { student: s, count: mine.length, avg };
    });
  }, [data]);
  if (failed) return <EmptyState title={t('classroom.loadFailed')} />;
  if (!data) return <Skeleton className="h-40 rounded-[1.25rem]" />;
  if (data.records.length === 0) return <EmptyState title={t('classroom.noGrades')} />;
  return (
    <div className="school-card bg-card overflow-hidden border">
      <h2 className="font-display px-5 pt-5 font-semibold">{t('classroom.gradesTitle')}</h2>
      <Table>
        <THead>
          <TR>
            <TH>{t('classroom.name')}</TH>
            <TH>{t('classroom.assessments')}</TH>
            <TH>{t('classroom.average')}</TH>
          </TR>
        </THead>
        <TBody>
          {rows.map(({ student, count, avg }) => (
            <TR key={student.id}>
              <TD>{studentName(student, locale)}</TD>
              <TD className="tabular-nums">{count}</TD>
              <TD>
                {avg === null ? (
                  '-'
                ) : (
                  <span className="flex items-center gap-3">
                    <span className="bg-muted h-1.5 w-24 overflow-hidden rounded-full">
                      <span
                        className="bg-primary block h-full rounded-full"
                        style={{ width: `${Math.min(100, Math.max(0, avg))}%` }}
                      />
                    </span>
                    <span className="tabular-nums">{Math.round(avg * 10) / 10}%</span>
                  </span>
                )}
              </TD>
            </TR>
          ))}
        </TBody>
      </Table>
    </div>
  );
}
