'use client';

import type { Route } from 'next';
import { Suspense, useCallback, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Shell } from '@/components/shell';
import { useI18n } from '@/components/i18n-provider';
import { usePrincipal } from '@/components/shell';
import {
  Badge,
  Button,
  Field,
  Input,
  Select,
  TBody,
  TD,
  TH,
  THead,
  TR,
  Table,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  useToast,
} from '@munaxa/ui';
import { PageTitle, SideForm, TablePanel, WithSidePanel } from '@/components/side-form';
import { RowEnd, RowMenu } from '@/components/table-parts';
import { useConfirm } from '@/components/confirm';
import {
  departmentsApi,
  leaveApi,
  positionsApi,
  type Department,
  type LeaveType,
  type Position,
} from '@/lib/people';
import { LeaveTypes } from '../leave/leave-types';
import { PoliciesAndShifts } from '../attendance-ops/policies-shifts';

/**
 * HR > HR settings (owner, 28 Dec 2026): the HR setup done once, in one place inside HR —
 * departments and job titles, leave types, and staff attendance policies and shifts. Each tab
 * shows only to those who may read it.
 */
export default function OrganizationPage() {
  return (
    <Shell>
      <Suspense fallback={null}>
        <HrSettings />
      </Suspense>
    </Shell>
  );
}

function HrSettings() {
  const { t } = useI18n();
  const principal = usePrincipal();
  const router = useRouter();
  const params = useSearchParams();
  const has = (p: string) => principal.permissions.includes(p) || principal.isPlatform;
  const canOrg = has('hr:org:read');
  const canManage = has('hr:org:manage');
  const canLeave = has('staff-leave:read');
  const canManageLeave = has('staff-leave:manage');
  const canAttendance = has('staff-attendance:read');

  const tabs = [
    ...(canOrg ? ['departments', 'positions'] : []),
    ...(canLeave ? ['leave-types'] : []),
    ...(canAttendance ? ['shifts'] : []),
  ];
  const asked = params.get('tab') ?? '';
  const tab = tabs.includes(asked) ? asked : (tabs[0] ?? 'departments');

  const [departments, setDepartments] = useState<Department[]>([]);
  const [positions, setPositions] = useState<Position[]>([]);
  const [types, setTypes] = useState<LeaveType[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [deps, pos, tys] = await Promise.all([
        canOrg ? departmentsApi.list() : Promise.resolve([] as Department[]),
        canOrg ? positionsApi.list() : Promise.resolve([] as Position[]),
        canLeave ? leaveApi.listTypes() : Promise.resolve([] as LeaveType[]),
      ]);
      setDepartments(deps);
      setPositions(pos);
      setTypes(tys);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load HR settings');
    } finally {
      setLoading(false);
    }
  }, [canOrg, canLeave]);

  useEffect(() => {
    void load();
  }, [load]);

  function openTab(next: string) {
    router.replace(`/people/org?tab=${next}` as Route, { scroll: false });
  }

  if (loading) {
    return <p className="text-muted-foreground">{t('common.loading')}</p>;
  }

  return (
    <div className="w-full space-y-6">
      <PageTitle title={t('nav.hrSettings')} />
      {error ? (
        <p className="text-sm text-destructive" role="alert">
          {error}
        </p>
      ) : null}

      <Tabs value={tab} onValueChange={openTab} className="school-tabs">
        <TabsList>
          {canOrg ? (
            <>
              <TabsTrigger value="departments">{t('hr.departments')}</TabsTrigger>
              <TabsTrigger value="positions">{t('hrSettings.jobTitles')}</TabsTrigger>
            </>
          ) : null}
          {canLeave ? <TabsTrigger value="leave-types">{t('hr.leaveTypes')}</TabsTrigger> : null}
          {canAttendance ? (
            <TabsTrigger value="shifts">{t('attendanceOps.policiesAndShifts')}</TabsTrigger>
          ) : null}
        </TabsList>
        {canOrg ? (
          <>
            <TabsContent value="departments" className="school-tabpanel">
              <DepartmentsCard departments={departments} canManage={canManage} onChanged={load} />
            </TabsContent>
            <TabsContent value="positions" className="school-tabpanel">
              <PositionsCard
                positions={positions}
                departments={departments}
                canManage={canManage}
                onChanged={load}
              />
            </TabsContent>
          </>
        ) : null}
        {canLeave ? (
          <TabsContent value="leave-types" className="school-tabpanel">
            <LeaveTypes types={types} canManage={canManageLeave} onChanged={load} />
          </TabsContent>
        ) : null}
        {canAttendance ? (
          <TabsContent value="shifts" className="school-tabpanel">
            <PoliciesAndShifts />
          </TabsContent>
        ) : null}
      </Tabs>
    </div>
  );
}

function DepartmentsCard({
  departments,
  canManage,
  onChanged,
}: {
  departments: Department[];
  canManage: boolean;
  onChanged: () => Promise<void>;
}) {
  const { t } = useI18n();
  const toast = useToast();
  const confirm = useConfirm();
  const EMPTY = { name: '', code: '', parentId: '' };
  const [form, setForm] = useState(EMPTY);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function reset() {
    setEditingId(null);
    setForm(EMPTY);
  }
  function startEdit(d: Department) {
    setEditingId(d.id);
    setForm({ name: d.name, code: d.code ?? '', parentId: d.parentId ?? '' });
  }

  async function save() {
    if (!form.name.trim()) return;
    setBusy(true);
    try {
      const data = {
        name: form.name.trim(),
        ...(form.code.trim() ? { code: form.code.trim() } : {}),
        ...(form.parentId ? { parentId: form.parentId } : {}),
      };
      if (editingId) await departmentsApi.update(editingId, data);
      else await departmentsApi.create(data);
      toast.success(editingId ? t('hr.deptUpdated') : t('hr.deptCreated'));
      reset();
      await onChanged();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Save failed');
    } finally {
      setBusy(false);
    }
  }

  async function remove(d: Department) {
    if (!(await confirm())) return;
    try {
      await departmentsApi.remove(d.id);
      await onChanged();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Delete failed');
    }
  }

  return (
    <WithSidePanel
      panel={
        canManage ? (
          <SideForm
            title={editingId ? t('hr.changeDepartment') : t('hr.addDepartment')}
            onSubmit={() => void save()}
            onCancel={reset}
            submitLabel={editingId ? t('common.save') : t('common.add')}
            busy={busy}
            disabled={!form.name.trim()}
          >
            <Field label={t('common.name')}>
              <Input
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="Science"
              />
            </Field>
            <Field label={t('hr.code')}>
              <Input
                value={form.code}
                onChange={(e) => setForm({ ...form, code: e.target.value })}
                placeholder="SCI"
              />
            </Field>
            <Field label={t('hr.parentDept')}>
              <Select
                value={form.parentId}
                onChange={(e) => setForm({ ...form, parentId: e.target.value })}
              >
                <option value="">{t('hr.none')}</option>
                {departments
                  .filter((d) => d.id !== editingId)
                  .map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
              </Select>
            </Field>
          </SideForm>
        ) : undefined
      }
    >
      <TablePanel>
        {departments.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('hr.noDepartments')}</p>
        ) : (
          <Table>
            <THead>
              <TR>
                <TH>{t('common.name')}</TH>
                <TH>{t('hr.parentDept')}</TH>
                <TH className="text-end">{t('hr.headcount')}</TH>
                {canManage ? <TH className="w-40" aria-label={t('common.actions')} /> : null}
              </TR>
            </THead>
            <TBody>
              {departments.map((d) => (
                <TR key={d.id} className={d.isActive ? undefined : 'opacity-60'}>
                  <TD>
                    <span className="font-medium">{d.name}</span>
                    {d.code ? (
                      <span className="ms-2 font-mono text-xs text-muted-foreground">{d.code}</span>
                    ) : null}
                  </TD>
                  <TD className="text-sm text-muted-foreground">{d.parent?.name ?? '—'}</TD>
                  <TD className="text-end font-mono text-xs">
                    <Badge tone="muted">{d.headcount ?? 0}</Badge>
                  </TD>
                  {canManage ? (
                    <TD>
                      <RowEnd>
                        <Button size="sm" variant="outline" onClick={() => startEdit(d)}>
                          {t('hr.change')}
                        </Button>
                        <RowMenu
                          label={t('common.actions')}
                          items={[
                            {
                              label: t('common.delete'),
                              destructive: true,
                              onSelect: () => void remove(d),
                            },
                          ]}
                        />
                      </RowEnd>
                    </TD>
                  ) : null}
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </TablePanel>
    </WithSidePanel>
  );
}

function PositionsCard({
  positions,
  departments,
  canManage,
  onChanged,
}: {
  positions: Position[];
  departments: Department[];
  canManage: boolean;
  onChanged: () => Promise<void>;
}) {
  const { t } = useI18n();
  const toast = useToast();
  const confirm = useConfirm();
  const EMPTY = { title: '', code: '', departmentId: '', budgetedHeadcount: '' };
  const [form, setForm] = useState(EMPTY);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function reset() {
    setEditingId(null);
    setForm(EMPTY);
  }
  function startEdit(p: Position) {
    setEditingId(p.id);
    setForm({
      title: p.title,
      code: p.code ?? '',
      departmentId: p.departmentId ?? '',
      budgetedHeadcount: p.budgetedHeadcount != null ? String(p.budgetedHeadcount) : '',
    });
  }

  async function save() {
    if (!form.title.trim()) return;
    setBusy(true);
    try {
      const data = {
        title: form.title.trim(),
        ...(form.code.trim() ? { code: form.code.trim() } : {}),
        ...(form.departmentId ? { departmentId: form.departmentId } : {}),
        ...(form.budgetedHeadcount ? { budgetedHeadcount: Number(form.budgetedHeadcount) } : {}),
      };
      if (editingId) await positionsApi.update(editingId, data);
      else await positionsApi.create(data);
      toast.success(editingId ? t('hr.posUpdated') : t('hr.posCreated'));
      reset();
      await onChanged();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Save failed');
    } finally {
      setBusy(false);
    }
  }

  async function remove(p: Position) {
    if (!(await confirm())) return;
    try {
      await positionsApi.remove(p.id);
      await onChanged();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Delete failed');
    }
  }

  return (
    <WithSidePanel
      panel={
        canManage ? (
          <SideForm
            title={editingId ? t('hr.changePosition') : t('hr.addPosition')}
            onSubmit={() => void save()}
            onCancel={reset}
            submitLabel={editingId ? t('common.save') : t('common.add')}
            busy={busy}
            disabled={!form.title.trim()}
          >
            <Field label={t('hr.title')}>
              <Input
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
                placeholder="Senior Teacher"
              />
            </Field>
            <Field label={t('hr.code')}>
              <Input
                value={form.code}
                onChange={(e) => setForm({ ...form, code: e.target.value })}
              />
            </Field>
            <Field label={t('people.department')}>
              <Select
                value={form.departmentId}
                onChange={(e) => setForm({ ...form, departmentId: e.target.value })}
              >
                <option value="">{t('hr.none')}</option>
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={t('hr.budgeted')}>
              <Input
                type="number"
                dir="ltr"
                min={0}
                value={form.budgetedHeadcount}
                onChange={(e) => setForm({ ...form, budgetedHeadcount: e.target.value })}
              />
            </Field>
          </SideForm>
        ) : undefined
      }
    >
      <TablePanel>
        {positions.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('hr.noPositions')}</p>
        ) : (
          <Table>
            <THead>
              <TR>
                <TH>{t('hr.title')}</TH>
                <TH>{t('people.department')}</TH>
                <TH className="text-end">{t('hr.filled')}</TH>
                <TH className="text-end">{t('hr.budgeted')}</TH>
                <TH className="text-end">{t('hr.vacancies')}</TH>
                {canManage ? <TH className="w-40" aria-label={t('common.actions')} /> : null}
              </TR>
            </THead>
            <TBody>
              {positions.map((p) => (
                <TR key={p.id} className={p.isActive ? undefined : 'opacity-60'}>
                  <TD>
                    <span className="font-medium">{p.title}</span>
                    {p.code ? (
                      <span className="ms-2 font-mono text-xs text-muted-foreground">{p.code}</span>
                    ) : null}
                  </TD>
                  <TD className="text-sm text-muted-foreground">{p.department?.name ?? '—'}</TD>
                  <TD className="text-end font-mono text-xs">{p.filled ?? 0}</TD>
                  <TD className="text-end font-mono text-xs">{p.budgetedHeadcount ?? '—'}</TD>
                  <TD className="text-end font-mono text-xs">
                    {p.vacancies != null ? (
                      <Badge tone={p.vacancies > 0 ? 'warning' : 'muted'}>{p.vacancies}</Badge>
                    ) : (
                      '—'
                    )}
                  </TD>
                  {canManage ? (
                    <TD>
                      <RowEnd>
                        <Button size="sm" variant="outline" onClick={() => startEdit(p)}>
                          {t('hr.change')}
                        </Button>
                        <RowMenu
                          label={t('common.actions')}
                          items={[
                            {
                              label: t('common.delete'),
                              destructive: true,
                              onSelect: () => void remove(p),
                            },
                          ]}
                        />
                      </RowEnd>
                    </TD>
                  ) : null}
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </TablePanel>
    </WithSidePanel>
  );
}
