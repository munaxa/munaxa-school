'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import type { Route } from 'next';
import { Shell } from '@/components/shell';
import { useI18n } from '@/components/i18n-provider';
import { useGridLabels } from '@/components/grid-labels';
import { useConfirm } from '@/components/confirm';
import { usePrincipal } from '@/components/shell';
import { StatusBadge } from '@/components/status-badge';
import {
  departmentsApi,
  employeesApi,
  hrDashboardApi,
  leaveApi,
  positionsApi,
  EMPLOYEE_STATUSES,
  type Department,
  type Employee,
  type HrAlert,
  type Position,
} from '@/lib/people';
import {
  Badge,
  Button,
  EmptyState,
  Field,
  Input,
  PageHeader,
  Select,
  useToast,
  type ColumnDef,
} from '@munaxa/ui';
import { EmployeeEditor } from './employee-editor';
import { StatBoard, StatCard, StatLead } from '@/components/stat-board';
import { PersonCell, RowEnd, RowMenu, initialsOf, shortDate } from '@/components/table-parts';
import { SchoolGrid } from '@/components/school-grid';

/** The row's Latin name — what it sorts by, and what its selection checkbox is called. */
function personName(employee: Employee): string {
  return `${employee.firstNameEn} ${employee.lastNameEn}`;
}

export default function EmployeesPage() {
  const { t } = useI18n();
  const confirm = useConfirm();
  const labels = useGridLabels();
  const principal = usePrincipal();
  const toast = useToast();
  const canManage = principal.permissions.includes('employee:manage') || principal.isPlatform;
  // What the old HR dashboard showed that needs someone to act (owner, 28 Dec 2026): leave
  // waiting for approval and papers about to expire. Each read needs its own permission.
  const canDashboard = principal.permissions.includes('hr:dashboard:read') || principal.isPlatform;
  const canLeave = principal.permissions.includes('staff-leave:read') || principal.isPlatform;

  const [employees, setEmployees] = useState<Employee[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [positions, setPositions] = useState<Position[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | 'teacher' | 'employee'>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<Employee | null>(null);
  const [pendingLeave, setPendingLeave] = useState<number | null>(null);
  const [alerts, setAlerts] = useState<HrAlert[]>([]);

  const load = useCallback(async () => {
    try {
      // One row per person. Everyone the school employs is an Employee — teaching is a facet on
      // that same record, so the directory reads it from there rather than merging a second list.
      const [emps, deps, pos] = await Promise.all([
        employeesApi.list({ includeInactive: true }),
        departmentsApi.list().catch(() => [] as Department[]),
        positionsApi.list().catch(() => [] as Position[]),
      ]);
      setEmployees(emps);
      setDepartments(deps);
      setPositions(pos);
      if (canLeave) {
        const waiting = await leaveApi.listRequests({ status: 'PENDING' }).catch(() => null);
        setPendingLeave(waiting ? waiting.length : null);
      }
      if (canDashboard) setAlerts(await hrDashboardApi.alerts(60).catch(() => [] as HrAlert[]));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load staff');
    } finally {
      setLoading(false);
    }
  }, [canDashboard, canLeave]);

  useEffect(() => {
    void load();
  }, [load]);

  /** Edit opens the full record (the list carries a summary), in the side panel. */
  async function openEditor(id: string) {
    try {
      setEditing(await employeesApi.get(id));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to load');
    }
  }

  async function download(format: 'csv' | 'xlsx') {
    try {
      await hrDashboardApi.exportRoster(format);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed');
    }
  }

  async function remove(id: string) {
    if (!(await confirm())) return;
    try {
      await employeesApi.remove(id);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Delete failed');
    }
  }

  const teachingCount = employees.filter((e) => e.teacher).length;

  const rows = useMemo<Employee[]>(() => {
    const q = query.trim().toLowerCase();
    return employees.filter((e) => {
      if (typeFilter === 'teacher' && !e.teacher) return false;
      if (typeFilter === 'employee' && e.teacher) return false;
      if (statusFilter !== 'all' && e.status !== statusFilter) return false;
      if (!q) return true;
      return (
        `${e.firstNameEn} ${e.lastNameEn}`.toLowerCase().includes(q) ||
        `${e.firstNameAr} ${e.lastNameAr}`.includes(query) ||
        e.jobTitle.toLowerCase().includes(q) ||
        (e.teacher?.specialization ?? '').toLowerCase().includes(q) ||
        (e.employeeNumber ?? '').toLowerCase().includes(q)
      );
    });
  }, [employees, query, typeFilter, statusFilter]);

  const columns = useMemo<ColumnDef<Employee>[]>(
    () => [
      {
        id: 'name',
        header: t('table.employee'),
        value: personName,
        sortable: true,
        rowHeader: true,
        multiline: true,
        width: 300,
        cell: (e) => (
          <PersonCell
            initials={initialsOf(e.firstNameEn, e.lastNameEn)}
            name={personName(e)}
            sub={
              <>
                {e.employeeNumber ? <span dir="ltr">{e.employeeNumber} · </span> : null}
                <span dir="rtl">
                  {e.firstNameAr} {e.lastNameAr}
                </span>
              </>
            }
            href={`/people/employees/${e.id}` as Route}
          />
        ),
      },
      {
        id: 'role',
        header: t('table.job'),
        value: (e) => e.jobTitle,
        sortable: true,
        multiline: true,
        cell: (e) => (
          <span className="block min-w-0">
            <span className="block truncate">{e.jobTitle}</span>
            {e.department ? (
              <span className="block truncate text-xs text-muted-foreground">
                {e.department.name}
              </span>
            ) : null}
          </span>
        ),
      },
      {
        id: 'type',
        header: t('people.type'),
        value: (e) => (e.teacher ? t('people.typeTeacher') : t('people.typeStaff')),
        sortable: true,
      },
      {
        id: 'status',
        header: t('common.status'),
        value: (e) => e.status,
        sortable: true,
        cell: (e) => <StatusBadge status={e.status} />,
      },
    ],
    [t],
  );

  const activeCount = employees.filter((e) => e.status === 'ACTIVE').length;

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
        <PageHeader
          title={t('nav.hrStaff')}
          align="center"
          actions={
            <div className="flex gap-2">
              {canDashboard ? (
                <>
                  <Button variant="outline" onClick={() => void download('csv')}>
                    CSV
                  </Button>
                  <Button variant="outline" onClick={() => void download('xlsx')}>
                    Excel
                  </Button>
                </>
              ) : null}
              {canManage ? (
                <Button onClick={() => setCreating(true)}>{t('people.addEmployee')}</Button>
              ) : null}
            </div>
          }
        />
        {error ? (
          <p className="text-sm text-destructive" role="alert">
            {error}
          </p>
        ) : null}

        <StatBoard
          lead={
            pendingLeave !== null ? (
              <StatLead
                value={pendingLeave}
                label={t('hr.pendingApprovals')}
                hint={t('hrStaff.leaveHint')}
                action={{ label: t('hrStaff.openLeave'), href: '/people/leave' }}
              />
            ) : (
              <StatLead value={employees.length} label={t('people.kpiStaff')} />
            )
          }
        >
          {pendingLeave !== null ? (
            <StatCard label={t('people.kpiStaff')} value={employees.length} />
          ) : null}
          <StatCard label={t('people.kpiTeachers')} value={teachingCount} />
          <StatCard label={t('people.kpiActive')} value={activeCount} />
          {canDashboard ? (
            <StatCard
              label={t('hrStaff.toRenew')}
              hint={t('hrStaff.toRenewHint')}
              value={alerts.length}
            />
          ) : null}
        </StatBoard>

        {alerts.length > 0 ? (
          <section className="school-panel p-5">
            <h2 className="mb-3 text-lg font-semibold">{t('hrStaff.toRenew')}</h2>
            <ul className="divide-y divide-border">
              {alerts.map((a) => (
                <li
                  key={`${a.type}-${a.entityId}`}
                  className="flex flex-wrap items-center justify-between gap-3 py-2.5 text-sm"
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <Badge tone={a.severity === 'overdue' ? 'danger' : 'warning'}>
                      {t(`hr.alertType.${a.type}`)}
                    </Badge>
                    <Link
                      href={`/people/employees/${a.employeeId}` as Route}
                      className="font-medium hover:text-primary-strong hover:underline"
                    >
                      {a.employeeName}
                    </Link>
                    <span className="truncate text-muted-foreground">{a.label}</span>
                  </span>
                  <span className="shrink-0 text-xs text-muted-foreground">
                    {shortDate(a.dueDate)} ·{' '}
                    {a.severity === 'overdue'
                      ? t('hr.overdue')
                      : `${a.daysRemaining} ${t('hr.daysLeft')}`}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {/* Filters */}
        <div className="flex flex-wrap items-end gap-2">
          <Field label={t('common.search')} className="flex-1">
            <Input
              value={query}
              placeholder={t('people.searchStaffPlaceholder')}
              onChange={(e) => setQuery(e.target.value)}
            />
          </Field>
          <Field label={t('people.type')}>
            <Select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value as typeof typeFilter)}
            >
              <option value="all">{t('common.all')}</option>
              <option value="teacher">{t('people.typeTeacher')}</option>
              <option value="employee">{t('people.typeStaff')}</option>
            </Select>
          </Field>
          <Field label={t('common.status')}>
            <Select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
              <option value="all">{t('common.all')}</option>
              {EMPLOYEE_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {t(`hr.status.${s}`)}
                </option>
              ))}
            </Select>
          </Field>
        </div>

        {/*
          The three filter controls above stay School's: type and status are domain vocabulary, and
          the free-text box searches the Arabic name without folding accents, which the grid's own
          search does. So `searchable` is off and the grid renders the rows School selected.
        */}
        <SchoolGrid
          rows={rows}
          columns={columns}
          getRowId={(e) => e.id}
          getRowLabel={(e) => personName(e)}
          labels={labels}
          searchable={false}
          rowHeight={60}
          aria-label={t('nav.hr')}
          emptyState={<EmptyState title={t('people.noStaff')} />}
          // The name opens the profile, so no Open button (owner, 28 Dec 2026); Edit stays.
          {...(canManage
            ? {
                rowActionsWidth: 140,
                rowActions: (e: Employee) => (
                  <RowEnd>
                    <Button variant="outline" size="sm" onClick={() => void openEditor(e.id)}>
                      {t('common.edit')}
                    </Button>
                    <RowMenu
                      label={t('table.more')}
                      items={[
                        {
                          label: t('common.delete'),
                          onSelect: () => void remove(e.id),
                          destructive: true,
                        },
                      ]}
                    />
                  </RowEnd>
                ),
              }
            : {})}
        />
        <p className="text-xs text-muted-foreground">{t('people.addTeacherHint')}</p>
      </div>

      {editing ? (
        <EmployeeEditor
          employee={editing}
          departments={departments}
          positions={positions}
          managers={employees}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            void load();
          }}
        />
      ) : null}
      {creating ? (
        <EmployeeEditor
          departments={departments}
          positions={positions}
          managers={employees}
          onClose={() => setCreating(false)}
          onSaved={() => {
            setCreating(false);
            void load();
          }}
        />
      ) : null}
    </Shell>
  );
}
