'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { classroomLabel } from '@school/domain';
import { Shell } from '@/components/shell';
import { useI18n } from '@/components/i18n-provider';
import { useGridLabels } from '@/components/grid-labels';
import {
  Badge,
  Button,
  Card,
  CardContent,
  Dialog,
  EmptyState,
  Field,
  Input,
  Select,
  Textarea,
  type ColumnDef,
} from '@munaxa/ui';
import { studentsApi, type ImportResult, type Student } from '@/lib/people';
import { sectionsApi, type Section } from '@/lib/structure';
import { StudentEditor, STUDENT_STATUSES } from './student-editor';
import { SchoolStat } from '@/components/classroom';
import { PersonCell, RowEnd, humanStatus, initialsOf, shortDate } from '@/components/table-parts';
import { SchoolGrid } from '@/components/school-grid';
import { SheetFact, SideSheet } from '@/components/side-sheet';

const STATUS_TONE: Record<string, 'success' | 'muted' | 'warning' | 'danger'> = {
  ACTIVE: 'success',
  INACTIVE: 'muted',
  GRADUATED: 'warning',
  WITHDRAWN: 'danger',
};

export default function StudentsPage() {
  const { t, locale } = useI18n();
  const router = useRouter();
  const labels = useGridLabels();
  const [students, setStudents] = useState<Student[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [importResult, setImportResult] = useState<ImportResult | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<Student | null>(null);
  // The name opens a side panel beside the table; the full profile is one button away.
  const [preview, setPreview] = useState<Student | null>(null);

  // Opening a student no longer pops a modal — it routes to the full-page Student Profile.
  const openProfile = useCallback(
    (s: Student) => router.push(`/people/students/${s.id}`),
    [router],
  );
  const [search, setSearch] = useState('');
  const [sections, setSections] = useState<Section[]>([]);

  // Client-side directory filters (server search handles the free-text query).
  const [fStatus, setFStatus] = useState('');
  const [fGrade, setFGrade] = useState('');
  const [fSection, setFSection] = useState('');

  const load = useCallback(async (query?: string) => {
    try {
      setStudents(await studentsApi.list(query));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load students');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // Sections (with their grade) let us label a student's class and drive the grade/section filters.
    sectionsApi
      .list()
      .then(setSections)
      .catch(() => undefined);
  }, []);

  // Load students on mount and whenever the search term changes (debounced server-side search).
  useEffect(() => {
    const id = setTimeout(() => void load(search.trim() || undefined), 300);
    return () => clearTimeout(id);
  }, [search, load]);

  const gradeName = useCallback(
    (sectionId?: string | null): string =>
      sections.find((s) => s.id === sectionId)?.grade?.nameEn ?? '—',
    [sections],
  );

  const sectionName = useCallback(
    (sectionId?: string | null): string => sections.find((s) => s.id === sectionId)?.name ?? '—',
    [sections],
  );

  const studentStatus = useCallback(
    (status: string) => {
      const label = t(`people.studentStatus.${status}`);
      return label.startsWith('people.') ? humanStatus(status) : label;
    },
    [t],
  );

  const columns = useMemo<ColumnDef<Student>[]>(
    () => [
      {
        id: 'name',
        header: t('table.student'),
        value: (s) => `${s.firstNameEn} ${s.lastNameEn}`,
        sortable: true,
        rowHeader: true,
        width: 260,
        // Initials beside a name over its Arabic form — a block, not a line of text.
        multiline: true,
        cell: (s) => (
          <PersonCell
            initials={initialsOf(s.firstNameEn, s.lastNameEn)}
            name={`${s.firstNameEn} ${s.lastNameEn}`}
            sub={`${s.firstNameAr} ${s.lastNameAr}`}
            subDir="rtl"
            onOpen={() => setPreview(s)}
          />
        ),
      },
      {
        id: 'studentNo',
        header: t('people.studentNo'),
        value: (s) => s.moeStudentNumber ?? '',
        sortable: true,
        cell: (s) => <span className="tabular-nums">{s.moeStudentNumber || '—'}</span>,
      },
      {
        id: 'class',
        header: t('table.class'),
        value: (s) => `${gradeName(s.sectionId)} ${sectionName(s.sectionId)}`,
        sortable: true,
        cell: (s) =>
          s.sectionId ? `${gradeName(s.sectionId)} · ${sectionName(s.sectionId)}` : '—',
      },
      {
        id: 'admitted',
        header: t('people.admitted'),
        value: (s) => s.enrollmentDate ?? '',
        sortable: true,
        cell: (s) => shortDate(s.enrollmentDate, locale),
      },
      {
        id: 'status',
        header: t('common.status'),
        value: (s) => s.status,
        sortable: true,
        cell: (s) => (
          <Badge tone={STATUS_TONE[s.status] ?? 'muted'}>{studentStatus(s.status)}</Badge>
        ),
      },
    ],
    [t, locale, gradeName, sectionName, studentStatus],
  );

  // Grades + sections for the filter dropdowns (derived from the sections master list).
  const grades = useMemo(
    () =>
      [
        ...new Map(
          sections
            .filter((s) => s.grade)
            .map((s) => [
              s.grade!.id,
              { id: s.grade!.id, name: s.grade!.nameEn, level: s.grade!.level },
            ]),
        ).values(),
      ].sort((a, b) => a.level - b.level),
    [sections],
  );

  const filtered = useMemo(
    () =>
      students.filter(
        (s) =>
          (!fStatus || s.status === fStatus) &&
          (!fGrade || sections.find((x) => x.id === s.sectionId)?.grade?.id === fGrade) &&
          (!fSection || s.sectionId === fSection),
      ),
    [students, sections, fStatus, fGrade, fSection],
  );

  const stats = useMemo(() => {
    const c = { total: students.length, ACTIVE: 0, INACTIVE: 0, GRADUATED: 0, WITHDRAWN: 0 };
    for (const s of students) if (s.status in c) c[s.status as keyof typeof c]++;
    return c;
  }, [students]);

  const hasFilters = Boolean(fStatus || fGrade || fSection);
  const clearFilters = () => {
    setFStatus('');
    setFGrade('');
    setFSection('');
  };

  function exportCsv() {
    const header = [
      'Student No.',
      'Name (EN)',
      'Name (AR)',
      'Grade',
      'Section',
      'Status',
      'Admitted',
    ];
    const rows = filtered.map((s) => [
      s.moeStudentNumber ?? '',
      `${s.firstNameEn} ${s.lastNameEn}`.trim(),
      `${s.firstNameAr} ${s.lastNameAr}`.trim(),
      gradeName(s.sectionId),
      sectionName(s.sectionId),
      s.status,
      s.enrollmentDate ? s.enrollmentDate.slice(0, 10) : '',
    ]);
    const csv = [header, ...rows]
      .map((r) => r.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(','))
      .join('\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `students-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <Shell>
      <div className="w-full space-y-6">
        {/* Header + primary actions. Registration is NOT done here — it lives in Admissions. */}
        <header className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <h1 className="font-display text-2xl font-semibold">{t('nav.people')}</h1>
            <p className="text-sm text-muted-foreground">{t('people.directorySubtitle')}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" onClick={exportCsv} disabled={filtered.length === 0}>
              <DownloadIcon />
              {t('common.export')}
            </Button>
            <Button variant="outline" onClick={() => setImportOpen(true)}>
              <UploadIcon />
              {t('people.importStudents')}
            </Button>
            <Link href="/admissions">
              <Button>
                <PlusIcon />
                {t('people.newRegistration')}
              </Button>
            </Link>
          </div>
        </header>

        {error ? (
          <p className="text-sm text-destructive" role="alert">
            {error}
          </p>
        ) : null}

        {/* Statistics */}
        <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
          <StatCard label={t('people.statTotal')} value={stats.total} loading={loading} />
          <StatCard label={t('people.statActive')} value={stats.ACTIVE} loading={loading} />
          <StatCard label={t('people.statInactive')} value={stats.INACTIVE} loading={loading} />
          <StatCard label={t('people.statGraduated')} value={stats.GRADUATED} loading={loading} />
          <StatCard label={t('people.statWithdrawn')} value={stats.WITHDRAWN} loading={loading} />
        </section>

        {/* Search + filters: one line, three fields (owner, 28 Dec 2026: fewer search fields).
            Grade and classroom are one "Class" list; gender was dropped. */}
        <div className="flex flex-wrap items-end gap-3">
          <Field label={t('common.search')} className="min-w-64 flex-1">
            <Input
              value={search}
              placeholder={t('people.searchPlaceholder')}
              onChange={(e) => setSearch(e.target.value)}
            />
          </Field>
          <Field label={t('people.classFilter')} className="w-56">
            <Select
              value={fSection ? `s:${fSection}` : fGrade ? `g:${fGrade}` : ''}
              onChange={(e) => {
                const v = e.target.value;
                setFGrade(v.startsWith('g:') ? v.slice(2) : '');
                setFSection(v.startsWith('s:') ? v.slice(2) : '');
              }}
            >
              <option value="">{t('people.allClasses')}</option>
              {grades.map((g) => (
                <optgroup key={g.id} label={g.name}>
                  <option value={`g:${g.id}`}>
                    {t('people.wholeGrade').replace('{grade}', g.name)}
                  </option>
                  {sections
                    .filter((x) => x.grade?.id === g.id)
                    .map((x) => (
                      <option key={x.id} value={`s:${x.id}`}>
                        {classroomLabel(x, locale)}
                      </option>
                    ))}
                </optgroup>
              ))}
            </Select>
          </Field>
          <Field label={t('common.status')} className="w-44">
            <Select value={fStatus} onChange={(e) => setFStatus(e.target.value)}>
              <option value="">{t('people.allStatuses')}</option>
              {STUDENT_STATUSES.map((st) => (
                <option key={st} value={st}>
                  {studentStatus(st)}
                </option>
              ))}
            </Select>
          </Field>
          {hasFilters ? (
            <Button variant="ghost" onClick={clearFilters}>
              {t('common.dismiss')}
            </Button>
          ) : null}
        </div>

        {/*
          The directory is a DataGrid rather than a Card-wrapped table: the grid supplies its own
          bordered surface, so nesting it in a Card would draw two. Search stays where it is —
          School's is a debounced *server* query, which the grid's client-side toolbar search is
          not, so `searchable` is off and the grid is handed already-filtered rows.
        */}
        <SchoolGrid
          rows={filtered}
          columns={columns}
          getRowId={(s) => s.id}
          getRowLabel={(s) => `${s.firstNameEn} ${s.lastNameEn}`}
          labels={labels}
          searchable={false}
          rowHeight={56}
          rowActionsWidth={96}
          aria-label={t('nav.people')}
          emptyState={
            <EmptyState
              title={students.length === 0 ? t('people.noStudents') : t('people.noStudentsMatch')}
            />
          }
          // The name opens the profile, so the row keeps only Edit (owner, 28 Dec 2026). Delete
          // lives in the student's profile, for a record entered by mistake (owner, 21 Dec 2026).
          rowActions={(s) => (
            <RowEnd>
              <Button variant="outline" size="sm" onClick={() => setEditing(s)}>
                {t('people.edit')}
              </Button>
            </RowEnd>
          )}
        />

        {/* Separation-of-concerns banner: registration happens in Admissions. */}
        <Card className="border-primary/20 bg-primary/5">
          <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4">
            <div className="min-w-0">
              <p className="text-sm font-medium">{t('people.registerBannerTitle')}</p>
              <p className="text-sm text-muted-foreground">{t('people.registerBannerBody')}</p>
            </div>
            <Link href="/admissions">
              <Button variant="outline">
                {t('people.goToAdmissions')}
                <span aria-hidden="true">→</span>
              </Button>
            </Link>
          </CardContent>
        </Card>
      </div>

      {preview ? (
        <SideSheet
          initials={initialsOf(preview.firstNameEn, preview.lastNameEn)}
          title={`${preview.firstNameEn} ${preview.lastNameEn}`}
          subtitle={
            <span dir="rtl">
              {preview.firstNameAr} {preview.lastNameAr}
            </span>
          }
          onClose={() => setPreview(null)}
          footer={
            <>
              <Button
                variant="outline"
                onClick={() => {
                  setEditing(preview);
                  setPreview(null);
                }}
              >
                {t('people.edit')}
              </Button>
              <Button onClick={() => openProfile(preview)}>{t('people.openProfile')}</Button>
            </>
          }
        >
          <div>
            <SheetFact
              label={t('table.class')}
              value={
                preview.sectionId
                  ? `${gradeName(preview.sectionId)} · ${sectionName(preview.sectionId)}`
                  : '—'
              }
            />
            <SheetFact label={t('people.studentNo')} value={preview.moeStudentNumber || '—'} />
            <SheetFact label={t('people.nationalId')} value={preview.nationalId || '—'} />
            <SheetFact
              label={t('people.admitted')}
              value={shortDate(preview.enrollmentDate, locale)}
            />
            <SheetFact
              label={t('common.status')}
              value={
                <Badge tone={STATUS_TONE[preview.status] ?? 'muted'}>
                  {studentStatus(preview.status)}
                </Badge>
              }
            />
          </div>
        </SideSheet>
      ) : null}

      {editing ? (
        <StudentEditor
          student={editing}
          onClose={() => setEditing(null)}
          onSaved={async () => {
            setEditing(null);
            await load(search.trim() || undefined);
          }}
        />
      ) : null}

      <Dialog
        open={importOpen}
        onClose={() => setImportOpen(false)}
        title={t('people.importStudents')}
        description={t('people.bulkImport')}
      >
        <ImportStudents
          onImported={() => load(search.trim() || undefined)}
          onResult={setImportResult}
          onError={setError}
        />
        {importResult ? (
          <p className="mt-2 text-sm text-muted-foreground">
            {t('people.importedSummary')
              .replace('{created}', String(importResult.created))
              .replace('{failed}', String(importResult.failed.length))}
          </p>
        ) : null}
      </Dialog>
    </Shell>
  );
}

/** Compact KPI tile for the directory statistics row. */
function StatCard({ label, value, loading }: { label: string; value: number; loading: boolean }) {
  return <SchoolStat label={label} value={value.toLocaleString('en-GB')} loading={loading} />;
}

function iconProps(size = 16) {
  return {
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.75,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true,
  };
}

function PlusIcon() {
  return (
    <svg {...iconProps()}>
      <path d="M12 5v14M5 12h14" />
    </svg>
  );
}

function DownloadIcon() {
  return (
    <svg {...iconProps()}>
      <path d="M12 4v11M7 11l5 4 5-4M5 20h14" />
    </svg>
  );
}

function UploadIcon() {
  return (
    <svg {...iconProps()}>
      <path d="M12 20V9M7 13l5-4 5 4M5 5h14" />
    </svg>
  );
}

function ImportStudents({
  onImported,
  onResult,
  onError,
}: {
  onImported: () => Promise<void>;
  onResult: (r: ImportResult) => void;
  onError: (m: string) => void;
}) {
  const { t } = useI18n();
  const [csv, setCsv] = useState(
    'firstNameEn,lastNameEn,firstNameAr,lastNameAr,moeStudentNumber\n',
  );

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    try {
      onResult(await studentsApi.import(csv));
      await onImported();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Import failed');
    }
  }

  return (
    <form onSubmit={(e) => void submit(e)} className="space-y-2">
      <Field label="CSV">
        <Textarea
          className="h-28 font-mono text-xs"
          value={csv}
          onChange={(e) => setCsv(e.target.value)}
        />
      </Field>
      <Button type="submit" variant="secondary">
        {t('people.importCsv')}
      </Button>
    </form>
  );
}
