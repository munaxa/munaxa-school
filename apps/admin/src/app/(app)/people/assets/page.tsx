'use client';

import { useCallback, useEffect, useState } from 'react';
import { Shell } from '@/components/shell';
import { useI18n } from '@/components/i18n-provider';
import { usePrincipal } from '@/components/shell';
import {
  Badge,
  EmptyState,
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
  useToast,
} from '@munaxa/ui';
import { PageTitle, SideForm, TablePanel, WithSidePanel } from '@/components/side-form';
import { RowMenu } from '@/components/table-parts';
import { StatBoard, StatCard, StatLead, leadButtonClass } from '@/components/stat-board';
import { useConfirm } from '@/components/confirm';
import {
  ASSET_CATEGORIES,
  ASSET_STATUSES,
  assetsApi,
  employeesApi,
  type Asset,
  type AssetCategory,
  type AssetStatus,
  type Employee,
} from '@/lib/people';

const STATUS_TONE: Record<AssetStatus, 'default' | 'success' | 'warning' | 'danger' | 'muted'> = {
  AVAILABLE: 'success',
  ASSIGNED: 'default',
  IN_REPAIR: 'warning',
  RETIRED: 'muted',
  LOST: 'danger',
};

export default function AssetsPage() {
  const { t } = useI18n();
  const principal = usePrincipal();
  const canManage = principal.permissions.includes('asset:manage') || principal.isPlatform;
  const toast = useToast();
  const confirm = useConfirm();
  const [assets, setAssets] = useState<Asset[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<AssetStatus | ''>('');
  const EMPTY = { assetTag: '', name: '', category: 'LAPTOP' as AssetCategory };
  const [form, setForm] = useState(EMPTY);
  const [busy, setBusy] = useState(false);
  const [assignFor, setAssignFor] = useState<string | null>(null);
  const [assignEmp, setAssignEmp] = useState('');

  const load = useCallback(async () => {
    try {
      // All assets once; the status filter works on the page so the cards count everything.
      const [as, emps] = await Promise.all([
        assetsApi.list(),
        employeesApi.list().catch(() => [] as Employee[]),
      ]);
      setAssets(as);
      setEmployees(emps);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const count = (st: AssetStatus) => assets.filter((a) => a.status === st).length;
  const shown = statusFilter ? assets.filter((a) => a.status === statusFilter) : assets;

  async function create() {
    if (!form.assetTag.trim() || !form.name.trim()) return;
    setBusy(true);
    try {
      await assetsApi.create({
        assetTag: form.assetTag.trim(),
        name: form.name.trim(),
        category: form.category,
      });
      toast.success(t('common.saved'));
      setForm(EMPTY);
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed');
    } finally {
      setBusy(false);
    }
  }

  async function assign(assetId: string) {
    if (!assignEmp) return;
    try {
      await assetsApi.assign(assetId, { employeeId: assignEmp });
      setAssignFor(null);
      setAssignEmp('');
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed');
    }
  }

  async function returnAsset(assetId: string) {
    try {
      await assetsApi.return(assetId, {});
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed');
    }
  }

  async function remove(a: Asset) {
    if (!(await confirm())) return;
    try {
      await assetsApi.remove(a.id);
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed');
    }
  }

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
        <PageTitle title={t('hr.assetRegister')} subtitle={t('assetsPage.subtitle')} />

        {/* Same look as Students and Finance (owner, 28 Dec 2026): the big card for what is
            ready to hand out, light cards for the rest. A card filters the table. */}
        <StatBoard
          lead={
            <StatLead
              value={count('AVAILABLE')}
              label={t('assetsPage.available')}
              hint={t('assetsPage.availableHint')}
            >
              <button
                type="button"
                className={leadButtonClass}
                onClick={() => setStatusFilter('AVAILABLE')}
              >
                {t('assetsPage.show')}
              </button>
            </StatLead>
          }
        >
          <StatCard
            label={t('assetsPage.assigned')}
            hint={t('assetsPage.assignedHint')}
            value={count('ASSIGNED')}
          />
          <StatCard
            label={t('hr.assetStatus.IN_REPAIR')}
            hint={t('assetsPage.repairHint')}
            value={count('IN_REPAIR')}
          />
          <StatCard
            label={t('hr.assetStatus.LOST')}
            hint={t('assetsPage.lostHint')}
            value={count('LOST')}
            {...(count('LOST') > 0 ? { tone: 'danger' as const } : {})}
          />
          <StatCard label={t('assetsPage.total')} value={assets.length} />
        </StatBoard>

        <WithSidePanel
          panel={
            canManage ? (
              <SideForm
                title={t('hr.addAsset')}
                onSubmit={() => void create()}
                onCancel={() => setForm(EMPTY)}
                submitLabel={t('common.add')}
                busy={busy}
                disabled={!form.assetTag.trim() || !form.name.trim()}
              >
                <Field label={t('common.name')}>
                  <Input
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                  />
                </Field>
                <Field label={t('hr.assetTag')}>
                  <Input
                    value={form.assetTag}
                    onChange={(e) => setForm({ ...form, assetTag: e.target.value })}
                    placeholder="LAP-001"
                  />
                </Field>
                <Field label={t('hr.assetCategory')}>
                  <Select
                    value={form.category}
                    onChange={(e) =>
                      setForm({ ...form, category: e.target.value as AssetCategory })
                    }
                  >
                    {ASSET_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {t(`hr.assetCat.${c}`)}
                      </option>
                    ))}
                  </Select>
                </Field>
              </SideForm>
            ) : undefined
          }
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-lg font-semibold">{t('hr.assets')}</h2>
            <Select
              className="w-48"
              aria-label={t('common.status')}
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as AssetStatus | '')}
            >
              <option value="">{t('hr.allStatuses')}</option>
              {ASSET_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {t(`hr.assetStatus.${s}`)}
                </option>
              ))}
            </Select>
          </div>
          <TablePanel>
            <Table>
              <THead>
                <TR>
                  <TH>{t('assetsPage.asset')}</TH>
                  <TH>{t('hr.assetTag')}</TH>
                  <TH>{t('hr.assetCategory')}</TH>
                  <TH>{t('common.status')}</TH>
                  <TH>{t('hr.assignee')}</TH>
                  {canManage ? <TH className="w-56" aria-label={t('common.actions')} /> : null}
                </TR>
              </THead>
              <TBody>
                {shown.length === 0 ? (
                  <TR>
                    <TD colSpan={canManage ? 6 : 5}>
                      <EmptyState title={t('hr.noAssetsRegistered')} />
                    </TD>
                  </TR>
                ) : null}
                {shown.map((a) => (
                  <TR key={a.id}>
                    <TD>
                      <span className="flex min-w-0 items-center gap-3">
                        <span aria-hidden="true" className="school-initials">
                          {(t(`hr.assetCat.${a.category}`)[0] ?? '?').toUpperCase()}
                        </span>
                        <span className="min-w-0">
                          <span className="block truncate font-semibold">{a.name}</span>
                          {a.serialNumber ? (
                            <span
                              className="block truncate text-xs text-muted-foreground"
                              dir="ltr"
                            >
                              {a.serialNumber}
                            </span>
                          ) : null}
                        </span>
                      </span>
                    </TD>
                    <TD className="whitespace-nowrap">
                      {/* The asset tag stands out on every row (owner, 28 Dec 2026). */}
                      <span className="school-tag" dir="ltr">
                        {a.assetTag}
                      </span>
                    </TD>
                    <TD>{t(`hr.assetCat.${a.category}`)}</TD>
                    <TD>
                      <Badge tone={STATUS_TONE[a.status]}>{t(`hr.assetStatus.${a.status}`)}</Badge>
                    </TD>
                    <TD className="text-sm">
                      {a.currentAssignee
                        ? `${a.currentAssignee.firstNameEn} ${a.currentAssignee.lastNameEn}`
                        : '—'}
                    </TD>
                    {canManage ? (
                      <TD>
                        {assignFor === a.id ? (
                          <div className="flex items-center gap-1">
                            <Select
                              className="w-40"
                              value={assignEmp}
                              onChange={(e) => setAssignEmp(e.target.value)}
                            >
                              <option value="">—</option>
                              {employees.map((emp) => (
                                <option key={emp.id} value={emp.id}>
                                  {emp.firstNameEn} {emp.lastNameEn}
                                </option>
                              ))}
                            </Select>
                            <Button
                              size="sm"
                              onClick={() => void assign(a.id)}
                              disabled={!assignEmp}
                            >
                              {t('common.save')}
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => {
                                setAssignFor(null);
                                setAssignEmp('');
                              }}
                            >
                              {t('common.cancel')}
                            </Button>
                          </div>
                        ) : (
                          <div className="flex items-center justify-end gap-1">
                            {a.status === 'AVAILABLE' ? (
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => setAssignFor(a.id)}
                              >
                                {t('hr.assign')}
                              </Button>
                            ) : null}
                            {a.status === 'ASSIGNED' ? (
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => void returnAsset(a.id)}
                              >
                                {t('hr.return')}
                              </Button>
                            ) : null}
                            <RowMenu
                              label={t('common.actions')}
                              items={[
                                {
                                  label: t('common.delete'),
                                  destructive: true,
                                  onSelect: () => void remove(a),
                                },
                              ]}
                            />
                          </div>
                        )}
                      </TD>
                    ) : null}
                  </TR>
                ))}
              </TBody>
            </Table>
          </TablePanel>
        </WithSidePanel>
      </div>
    </Shell>
  );
}
