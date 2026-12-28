'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import type { Route } from 'next';
import { PersonCell, RowEnd, RowMenu, initialsOf } from '@/components/table-parts';
import { Shell } from '@/components/shell';
import { useI18n } from '@/components/i18n-provider';
import { useGridLabels } from '@/components/grid-labels';
import { useConfirm } from '@/components/confirm';
import { StatusBadge } from '@/components/status-badge';
import { teachersApi, teacherSubjects, type Teacher } from '@/lib/people';
import { EmptyState, PageHeader, type ColumnDef } from '@munaxa/ui';
import { SchoolGrid } from '@/components/school-grid';

/**
 * The teaching staff of the school — a view of HR, not a second directory.
 *
 * Nobody is added here. A teacher is an employee first: HR creates the person and marks them as
 * teaching staff, choosing the subjects they instruct, and that is what puts them on this list.
 * Keeping one door in means a teacher always has a contract, a manager and a lifecycle behind
 * them, instead of a name that exists only in the timetable.
 */
export default function TeachersPage() {
  const { t } = useI18n();
  const confirm = useConfirm();
  const labels = useGridLabels();
  const [teachers, setTeachers] = useState<Teacher[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      setTeachers(await teachersApi.list());
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load teachers');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function remove(id: string) {
    if (!(await confirm({ description: t('people.stopTeachingConfirm') }))) return;
    try {
      await teachersApi.remove(id);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Delete failed');
    }
  }

  const columns = useMemo<ColumnDef<Teacher>[]>(
    () => [
      {
        id: 'name',
        header: t('common.name'),
        value: (tch) => `${tch.firstNameEn} ${tch.lastNameEn}`,
        sortable: true,
        rowHeader: true,
        multiline: true,
        width: 300,
        // Same person cell as HR > Staff (owner, 28 Dec 2026: fix the Teachers table width).
        cell: (tch) => (
          <PersonCell
            initials={initialsOf(tch.firstNameEn, tch.lastNameEn)}
            name={`${tch.firstNameEn} ${tch.lastNameEn}`}
            sub={
              <>
                {tch.employeeNumber ? <span dir="ltr">{tch.employeeNumber} · </span> : null}
                <span dir="rtl">
                  {tch.firstNameAr} {tch.lastNameAr}
                </span>
              </>
            }
            {...(tch.employeeId ? { href: `/people/employees/${tch.employeeId}` as Route } : {})}
          />
        ),
      },
      {
        id: 'subjects',
        header: t('people.subjectsTaught'),
        multiline: true,
        width: 340,
        value: (tch) =>
          teacherSubjects(tch)
            .map((s) => s.nameEn)
            .join(', '),
        cell: (tch) => {
          const subjects = teacherSubjects(tch);
          if (subjects.length === 0) {
            return <span className="text-xs text-muted-foreground">{t('people.noSubjects')}</span>;
          }
          return (
            <span className="flex flex-wrap gap-1">
              {subjects.map((s) => (
                <span
                  key={s.id}
                  className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px]"
                  style={{ background: `${s.colorHex}22` }}
                >
                  <span className="h-2 w-2 rounded-full" style={{ background: s.colorHex }} />
                  {s.nameEn}
                </span>
              ))}
            </span>
          );
        },
      },
      {
        id: 'specialization',
        header: t('people.specialization'),
        width: 200,
        value: (tch) => tch.specialization ?? '',
        sortable: true,
        cell: (tch) => tch.specialization || '—',
      },
      {
        id: 'status',
        header: t('common.status'),
        value: (tch) => tch.status,
        sortable: true,
        cell: (tch) => <StatusBadge status={tch.status} />,
      },
    ],
    [t],
  );

  if (loading) {
    return (
      <Shell>
        <p className="text-muted-foreground">{t('common.loading')}</p>
      </Shell>
    );
  }

  return (
    <Shell>
      <div className="w-full space-y-6">
        <PageHeader title={t('nav.teachers')} description={t('people.teacherFromHrHint')} />
        {error ? (
          <p className="text-sm text-destructive" role="alert">
            {error}
          </p>
        ) : null}

        <SchoolGrid
          rows={teachers}
          columns={columns}
          getRowId={(tch) => tch.id}
          getRowLabel={(tch) => `${tch.firstNameEn} ${tch.lastNameEn}`}
          labels={labels}
          aria-label={t('nav.teachers')}
          emptyState={<EmptyState title={t('people.noTeachers')} />}
          rowHeight={60}
          rowActionsWidth={72}
          rowActions={(tch) => (
            <RowEnd>
              <RowMenu
                label={t('table.more')}
                items={[
                  {
                    label: t('people.stopTeaching'),
                    onSelect: () => void remove(tch.id),
                    destructive: true,
                  },
                ]}
              />
            </RowEnd>
          )}
        />
      </div>
    </Shell>
  );
}
