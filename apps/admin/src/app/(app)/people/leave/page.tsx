'use client';

import type { Route } from 'next';
import { Suspense, useCallback, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Shell, usePrincipal } from '@/components/shell';
import { useI18n } from '@/components/i18n-provider';
import { useConfirm } from '@/components/confirm';
import { StatCard, StatLead } from '@/components/stat-board';
import { PersonCell, RowEnd, RowMenu, initialsOf, shortDate } from '@/components/table-parts';
import {
  Button,
  EmptyState,
  Field,
  Input,
  Spinner,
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
import { leaveApi, type LeaveRequest, type LeaveType } from '@/lib/people';

/**
 * Staff leave (owner, 22 Dec 2026): the requests waiting for an answer as the big card, and two
 * folder tabs, Waiting for approval and Leave types, with the leave type form in a side panel.
 */
export default function LeaveManagementPage() {
  return (
    <Shell>
      <Suspense fallback={null}>
        <LeaveManagement />
      </Suspense>
    </Shell>
  );
}

function LeaveManagement() {
  const { t } = useI18n();
  const principal = usePrincipal();
  const router = useRouter();
  const params = useSearchParams();
  const canManage = principal.permissions.includes('staff-leave:manage') || principal.isPlatform;
  const canApprove = principal.permissions.includes('staff-leave:approve') || principal.isPlatform;
  const tab = !canApprove || params.get('tab') === 'types' ? 'types' : 'waiting';

  const [types, setTypes] = useState<LeaveType[]>([]);
  const [pending, setPending] = useState<LeaveRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [tys, reqs] = await Promise.all([
        leaveApi.listTypes(),
        leaveApi.listRequests({ status: 'PENDING' }).catch(() => [] as LeaveRequest[]),
      ]);
      setTypes(tys);
      setPending(reqs);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load leave');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  function openTab(next: string) {
    router.replace(next === 'types' ? '/people/leave?tab=types' : '/people/leave', {
      scroll: false,
    });
  }

  const mostLevels = types.reduce((m, ty) => Math.max(m, ty.approvalLevels), 0);

  return (
    <div className="w-full space-y-6">
      <header>
        <h1 className="font-display text-2xl font-semibold">{t('hr.leaveManagement')}</h1>
        <p className="text-muted-foreground text-sm">{t('leavePage.subtitle')}</p>
      </header>
      {error ? (
        <p className="text-destructive text-sm" role="alert">
          {error}
        </p>
      ) : null}

      {loading ? (
        <div className="flex justify-center py-16">
          <Spinner />
        </div>
      ) : (
        <>
          <section className="grid gap-4 lg:grid-cols-[1fr_1.6fr]">
            <StatLead
              value={canApprove ? pending.length : types.length}
              label={canApprove ? t('leavePage.waitingLead') : t('hr.leaveTypes')}
              hint={canApprove ? t('leavePage.waitingHint') : t('leavePage.typesHint')}
            />
            <div className="grid gap-4">
              <StatCard
                label={t('hr.leaveTypes')}
                hint={t('leavePage.typesHint')}
                value={types.length}
              />
              <StatCard
                label={t('leavePage.mostLevels')}
                hint={t('leavePage.mostLevelsHint')}
                value={mostLevels || '—'}
              />
            </div>
          </section>

          <Tabs value={tab} onValueChange={openTab} className="school-tabs">
            <TabsList>
              {canApprove ? (
                <TabsTrigger value="waiting">{t('leavePage.tabWaiting')}</TabsTrigger>
              ) : null}
              <TabsTrigger value="types">{t('hr.leaveTypes')}</TabsTrigger>
            </TabsList>
            {canApprove ? (
              <TabsContent value="waiting" className="school-tabpanel">
                <ApprovalQueue pending={pending} onChanged={load} />
              </TabsContent>
            ) : null}
            <TabsContent value="types" className="school-tabpanel">
              <LeaveTypes types={types} canManage={canManage} onChanged={load} />
            </TabsContent>
          </Tabs>
        </>
      )}
    </div>
  );
}

function ApprovalQueue({
  pending,
  onChanged,
}: {
  pending: LeaveRequest[];
  onChanged: () => Promise<void>;
}) {
  const { t, locale } = useI18n();
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);

  async function decide(id: string, action: 'approve' | 'reject') {
    setBusy(id);
    try {
      if (action === 'approve') await leaveApi.approve(id);
      else await leaveApi.reject(id);
      await onChanged();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed');
    } finally {
      setBusy(null);
    }
  }

  if (pending.length === 0) return <EmptyState title={t('hr.noPendingLeave')} />;

  return (
    <div className="school-panel p-3">
      <Table>
        <THead>
          <TR>
            <TH>{t('leavePage.employee')}</TH>
            <TH>{t('leavePage.leaveType')}</TH>
            <TH>{t('leavePage.from')}</TH>
            <TH>{t('leavePage.to')}</TH>
            <TH>{t('hr.days')}</TH>
            <TH className="w-52" aria-label={t('common.actions')} />
          </TR>
        </THead>
        <TBody>
          {pending.map((r) => (
            <TR key={r.id}>
              <TD>
                <PersonCell
                  initials={initialsOf(r.employee.firstNameEn, r.employee.lastNameEn)}
                  name={`${r.employee.firstNameEn} ${r.employee.lastNameEn}`}
                  sub={r.reason ?? undefined}
                  href={`/people/employees/${r.employee.id}` as Route}
                />
              </TD>
              <TD>
                {r.leaveType.name}
                {r.requiredLevels > 1 ? (
                  <span className="text-muted-foreground block text-xs">
                    {t('leavePage.step')
                      .replace('{n}', String(r.currentLevel))
                      .replace('{of}', String(r.requiredLevels))}
                  </span>
                ) : null}
              </TD>
              <TD className="whitespace-nowrap">{shortDate(r.startDate, locale)}</TD>
              <TD className="whitespace-nowrap">{shortDate(r.endDate, locale)}</TD>
              <TD>{Number(r.workingDays)}</TD>
              <TD>
                <RowEnd>
                  <Button
                    size="sm"
                    disabled={busy === r.id}
                    onClick={() => void decide(r.id, 'approve')}
                  >
                    {t('hr.approve')}
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy === r.id}
                    onClick={() => void decide(r.id, 'reject')}
                  >
                    {t('hr.reject')}
                  </Button>
                </RowEnd>
              </TD>
            </TR>
          ))}
        </TBody>
      </Table>
    </div>
  );
}

function LeaveTypes({
  types,
  canManage,
  onChanged,
}: {
  types: LeaveType[];
  canManage: boolean;
  onChanged: () => Promise<void>;
}) {
  const { t } = useI18n();
  const toast = useToast();
  const confirm = useConfirm();
  const EMPTY = { name: '', defaultAnnualDays: '', approvalLevels: '1', paid: true };
  const [form, setForm] = useState(EMPTY);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function reset() {
    setEditingId(null);
    setForm(EMPTY);
  }
  function startEdit(ty: LeaveType) {
    setEditingId(ty.id);
    setForm({
      name: ty.name,
      defaultAnnualDays: ty.defaultAnnualDays != null ? String(ty.defaultAnnualDays) : '',
      approvalLevels: String(ty.approvalLevels),
      paid: ty.paid,
    });
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!form.name.trim()) return;
    setBusy(true);
    try {
      const data = {
        name: form.name.trim(),
        paid: form.paid,
        approvalLevels: Number(form.approvalLevels) || 1,
        ...(form.defaultAnnualDays ? { defaultAnnualDays: Number(form.defaultAnnualDays) } : {}),
      };
      if (editingId) await leaveApi.updateType(editingId, data);
      else await leaveApi.createType(data);
      toast.success(t('common.saved'));
      reset();
      await onChanged();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setBusy(false);
    }
  }

  async function remove(ty: LeaveType) {
    if (!(await confirm())) return;
    try {
      await leaveApi.removeType(ty.id);
      if (editingId === ty.id) reset();
      await onChanged();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Delete failed');
    }
  }

  return (
    <div
      className={
        canManage ? 'grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_22rem]' : undefined
      }
    >
      <div className="school-panel p-3">
        <Table>
          <THead>
            <TR>
              <TH>{t('leavePage.leaveType')}</TH>
              <TH>{t('hr.paid')}</TH>
              <TH>{t('leavePage.daysAYear')}</TH>
              <TH>{t('leavePage.approvalLevels')}</TH>
              {canManage ? <TH className="w-40" aria-label={t('common.actions')} /> : null}
            </TR>
          </THead>
          <TBody>
            {types.map((ty) => (
              <TR key={ty.id}>
                <TD className="font-semibold">{ty.name}</TD>
                <TD>{ty.paid ? t('hr.paid') : t('hr.unpaid')}</TD>
                <TD>{ty.defaultAnnualDays ?? '—'}</TD>
                <TD>{ty.approvalLevels}</TD>
                {canManage ? (
                  <TD>
                    <RowEnd>
                      <Button variant="outline" size="sm" onClick={() => startEdit(ty)}>
                        {t('leavePage.change')}
                      </Button>
                      <RowMenu
                        label={t('common.actions')}
                        items={[
                          {
                            label: t('common.delete'),
                            destructive: true,
                            onSelect: () => void remove(ty),
                          },
                        ]}
                      />
                    </RowEnd>
                  </TD>
                ) : null}
              </TR>
            ))}
            {types.length === 0 ? (
              <TR>
                <TD colSpan={canManage ? 5 : 4}>
                  <EmptyState title={t('hr.noLeaveTypes')} />
                </TD>
              </TR>
            ) : null}
          </TBody>
        </Table>
      </div>

      {canManage ? (
        <form
          onSubmit={(e) => void save(e)}
          className="school-panel space-y-3 p-5 lg:sticky lg:top-4"
        >
          <h3 className="text-lg font-semibold">
            {editingId ? t('leavePage.changeType') : t('leavePage.addType')}
          </h3>
          <Field label={t('common.name')}>
            <Input
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              required
            />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label={t('leavePage.daysAYear')}>
              <Input
                type="number"
                dir="ltr"
                min={0}
                value={form.defaultAnnualDays}
                onChange={(e) => setForm({ ...form, defaultAnnualDays: e.target.value })}
              />
            </Field>
            <Field label={t('leavePage.approvalLevels')}>
              <Input
                type="number"
                dir="ltr"
                min={1}
                max={5}
                value={form.approvalLevels}
                onChange={(e) => setForm({ ...form, approvalLevels: e.target.value })}
              />
            </Field>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              className="h-4 w-4"
              checked={form.paid}
              onChange={(e) => setForm({ ...form, paid: e.target.checked })}
            />
            {t('hr.paid')}
          </label>
          <div className="flex gap-2">
            <Button type="submit" className="flex-1" disabled={busy || !form.name.trim()}>
              {editingId ? t('common.save') : t('common.add')}
            </Button>
            <Button type="button" variant="outline" onClick={reset} disabled={busy}>
              {t('common.cancel')}
            </Button>
          </div>
        </form>
      ) : null}
    </div>
  );
}
