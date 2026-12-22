'use client';

import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useParams, usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useI18n } from '@/components/i18n-provider';
import { usePrincipal } from '@/components/shell';
import {
  Badge,
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Spinner,
  Tabs,
  TabsList,
  TabsTrigger,
  useToast,
} from '@munaxa/ui';
import { ChevronDown } from '@munaxa/platform/icons';
import { RowMenu, humanStatus, shortDate } from '@/components/table-parts';
import { useConfirm } from '@/components/confirm';
import { AppAccessButton } from '@/components/app-access';
import { fullNameAr, fullNameEn, studentsApi, type Student } from '@/lib/people';
import { StudentEditor } from '../student-editor';
import { PlaceholderTab } from './tabs/placeholder-tab';

const TabSpinner = () => (
  <div className="flex justify-center py-16">
    <Spinner />
  </div>
);

// Heavy tab panels are code-split: a tab's bundle + data load only when it becomes active.
const OverviewTab = dynamic(() => import('./tabs/overview-tab').then((m) => m.OverviewTab), {
  loading: TabSpinner,
});
const ParentsTab = dynamic(() => import('./tabs/parents-tab').then((m) => m.ParentsTab), {
  loading: TabSpinner,
});
const FinanceTab = dynamic(() => import('./tabs/finance-tab').then((m) => m.FinanceTab), {
  loading: TabSpinner,
});
const TransportTab = dynamic(() => import('./tabs/transport-tab').then((m) => m.TransportTab), {
  loading: TabSpinner,
});
const VaccinesTab = dynamic(() => import('./tabs/vaccines-tab').then((m) => m.VaccinesTab), {
  loading: TabSpinner,
});

interface TabDef {
  key: string;
  labelKey: string;
  /** Permission required to see the tab (falls back to visible when unset). */
  perm?: string;
}

// Single unified tab layout reused by every module — only the default `?tab=` differs per entry.
const TABS: TabDef[] = [
  { key: 'overview', labelKey: 'studentProfile.tabOverview' },
  { key: 'parents', labelKey: 'people.parents' },
  { key: 'academics', labelKey: 'studentProfile.tabAcademics' },
  { key: 'attendance', labelKey: 'nav.attendance' },
  { key: 'finance', labelKey: 'nav.finance', perm: 'finance:manage' },
  { key: 'transport', labelKey: 'nav.fleet' },
  { key: 'medical', labelKey: 'studentProfile.tabMedical' },
  { key: 'documents', labelKey: 'studentProfile.tabDocuments' },
  { key: 'vaccines', labelKey: 'people.vaccines' },
  { key: 'communication', labelKey: 'nav.communication' },
  { key: 'timeline', labelKey: 'studentProfile.tabTimeline' },
  { key: 'audit', labelKey: 'studentProfile.tabAudit' },
];

/** The tabs always in view; the others open from More. */
const MAIN_TABS = new Set(['overview', 'parents', 'academics', 'attendance', 'finance', 'medical']);

/**
 * Full-page Student Profile — the single workspace for one student, shared by every module.
 * The identity header stays mounted while tabs switch; the active tab is driven entirely by the
 * `?tab=` query param so refresh, deep links and browser back/forward all work. Each tab is
 * lazy-loaded and fetches its own data, so inactive tabs cost nothing.
 */
export function StudentProfile() {
  const { t, locale } = useI18n();
  const toast = useToast();
  const confirm = useConfirm();
  const principal = usePrincipal();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const params = useParams<{ studentId: string }>();
  const studentId = params.studentId;

  const [student, setStudent] = useState<Student | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  // Deletion is only for a draft student with no dependent records; otherwise the API blocks it and we
  // hide Delete, pointing the registrar to Withdraw / Cancel Admission (Decision — deletion rules).
  const [deletable, setDeletable] = useState(false);

  const canSee = useMemo(() => {
    const held = new Set(principal.permissions);
    return (perm?: string) => !perm || held.has(perm) || principal.isPlatform;
  }, [principal]);

  const visibleTabs = useMemo(() => TABS.filter((tab) => canSee(tab.perm)), [canSee]);
  const mainTabs = visibleTabs.filter((tab) => MAIN_TABS.has(tab.key));
  const moreTabs = visibleTabs.filter((tab) => !MAIN_TABS.has(tab.key));

  // Active tab from the URL (single source of truth) — defaults to the first visible tab.
  const requested = searchParams.get('tab') ?? 'overview';
  const activeTab = visibleTabs.some((tb) => tb.key === requested)
    ? requested
    : (visibleTabs[0]?.key ?? 'overview');

  const setTab = useCallback(
    (key: string) => {
      const qs = new URLSearchParams(searchParams.toString());
      qs.set('tab', key);
      // Template-literal path isn't statically a typed Route; cast as elsewhere in the app.
      // Required for `next build` (typedRoutes); local type-aware lint lacks .next/types and
      // sees it as redundant — disable that rule here.

      router.push(`${pathname}?${qs.toString()}` as never);
    },
    [router, pathname, searchParams],
  );

  const loadStudent = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setStudent(await studentsApi.get(studentId));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load student');
    } finally {
      setLoading(false);
    }
  }, [studentId]);

  useEffect(() => {
    void loadStudent();
  }, [loadStudent]);

  // Whether Delete may be shown (else the registrar withdraws / cancels the admission).
  useEffect(() => {
    let active = true;
    studentsApi
      .deletability(studentId)
      .then((d) => active && setDeletable(d.deletable))
      .catch(() => active && setDeletable(false));
    return () => {
      active = false;
    };
  }, [studentId]);

  async function remove() {
    if (!student) return;
    if (!(await confirm())) return;
    try {
      await studentsApi.remove(student.id);
      toast.success(t('people.studentDeleted'));
      router.push('/people/students');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Delete failed');
    }
  }

  if (loading) {
    return (
      <div className="flex justify-center py-24">
        <Spinner />
      </div>
    );
  }

  if (error || !student) {
    return (
      <div className="mx-auto max-w-2xl space-y-4 py-12 text-center">
        <p className="text-sm text-destructive" role="alert">
          {error ?? t('people.noStudents')}
        </p>
        <Link href="/people/students">
          <Button variant="outline">{t('studentProfile.backToStudents')}</Button>
        </Link>
      </div>
    );
  }

  const activeMore = moreTabs.find((tab) => tab.key === activeTab);
  const initials =
    `${student.firstNameEn[0] ?? ''}${student.lastNameEn[0] ?? ''}`.toUpperCase() || '?';

  return (
    <div className="mx-auto w-full max-w-7xl space-y-5">
      <Link
        href="/people/students"
        className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <span aria-hidden="true">←</span> {t('studentProfile.backToStudents')}
      </Link>

      {/* Persistent identity header — stays mounted across tab switches. */}
      <section className="school-panel flex flex-wrap items-center justify-between gap-4 p-5">
        <div className="flex items-center gap-4">
          <div className="bg-primary/10 text-primary-800 flex h-[4.5rem] w-[4.5rem] shrink-0 items-center justify-center rounded-[1.25rem] font-display text-2xl font-semibold dark:text-foreground">
            {initials}
          </div>
          <div className="space-y-2">
            <div className="flex flex-wrap items-baseline gap-x-3">
              <h1 className="font-display text-2xl font-semibold">{fullNameEn(student)}</h1>
              <span className="text-lg text-muted-foreground" dir="rtl">
                {fullNameAr(student)}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone={student.status === 'ACTIVE' ? 'success' : 'muted'}>
                {humanStatus(student.status)}
              </Badge>
              <Meta label={t('people.studentNumber')} value={student.studentNumber} />
              <Meta label={t('people.studentNo')} value={student.moeStudentNumber} />
              <Meta
                label={t('people.admitted')}
                value={student.enrollmentDate ? shortDate(student.enrollmentDate, locale) : null}
              />
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <AppAccessButton
            kind="students"
            recordId={student.id}
            hasAccess={Boolean(student.userId)}
          />
          <Button variant="outline" onClick={() => setEditing(true)}>
            {t('people.edit')}
          </Button>
          <Link href="/people/cards">
            <Button variant="outline">{t('studentProfile.printCard')}</Button>
          </Link>
          <RowMenu
            label={t('studentProfile.moreActions')}
            items={[
              {
                label: t('studentProfile.openInFinance'),
                onSelect: () =>
                  router.push(`/finance?studentId=${encodeURIComponent(student.id)}` as never),
              },
              ...(deletable
                ? [{ label: t('common.delete'), onSelect: () => void remove(), destructive: true }]
                : []),
            ]}
          />
        </div>
      </section>

      {/* Folder tabs: the main six, the rest under More (owner, 21 Dec 2026). */}
      <Tabs value={activeTab} onValueChange={setTab} className="school-tabs">
        <TabsList>
          {mainTabs.map((tab) => (
            <TabsTrigger key={tab.key} value={tab.key}>
              {t(tab.labelKey)}
            </TabsTrigger>
          ))}
          {moreTabs.length > 0 ? (
            <DropdownMenu>
              <DropdownMenuTrigger
                className="school-tab-more"
                data-active={activeMore ? 'true' : undefined}
              >
                {activeMore ? t(activeMore.labelKey) : t('studentProfile.moreTabs')}
                <ChevronDown aria-hidden className="h-4 w-4" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start">
                {moreTabs.map((tab) => (
                  <DropdownMenuItem key={tab.key} onSelect={() => setTab(tab.key)}>
                    {t(tab.labelKey)}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          ) : null}
        </TabsList>
      </Tabs>

      {/* Active tab panel (lazy-loaded) */}
      <div role="tabpanel" className="school-tabpanel focus-visible:outline-none">
        <TabPanel activeTab={activeTab} student={student} onChanged={loadStudent} />
      </div>

      {editing ? (
        <StudentEditor
          student={student}
          onClose={() => setEditing(false)}
          onSaved={async () => {
            setEditing(false);
            await loadStudent();
          }}
        />
      ) : null}
    </div>
  );
}

function TabPanel({
  activeTab,
  student,
  onChanged,
}: {
  activeTab: string;
  student: Student;
  onChanged?: (() => void | Promise<void>) | undefined;
}): ReactNode {
  switch (activeTab) {
    case 'overview':
      return <OverviewTab student={student} onChanged={onChanged} />;
    case 'parents':
      return <ParentsTab student={student} />;
    case 'finance':
      return <FinanceTab studentId={student.id} />;
    case 'transport':
      return <TransportTab student={student} />;
    case 'vaccines':
      return <VaccinesTab studentId={student.id} />;
    case 'medical':
      return <PlaceholderTab titleKey="studentProfile.tabMedical" />;
    case 'academics':
      return <PlaceholderTab titleKey="studentProfile.tabAcademics" />;
    case 'attendance':
      return <PlaceholderTab titleKey="nav.attendance" />;
    case 'documents':
      return <PlaceholderTab titleKey="studentProfile.tabDocuments" />;
    case 'communication':
      return <PlaceholderTab titleKey="nav.communication" />;
    case 'timeline':
      return <PlaceholderTab titleKey="studentProfile.tabTimeline" />;
    case 'audit':
      return <PlaceholderTab titleKey="studentProfile.tabAudit" />;
    default:
      return <OverviewTab student={student} onChanged={onChanged} />;
  }
}

function Meta({ label, value }: { label: string; value?: string | null | undefined }) {
  if (!value) return null;
  return (
    <span className="bg-primary/5 border-primary/10 inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[13px] text-muted-foreground">
      {label}
      <span className="font-semibold text-foreground">{value}</span>
    </span>
  );
}
