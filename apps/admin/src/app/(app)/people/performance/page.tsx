'use client';

import { useCallback, useEffect, useState } from 'react';
import { Shell } from '@/components/shell';
import { useI18n } from '@/components/i18n-provider';
import { usePrincipal } from '@/components/shell';
import {
  Badge,
  Button,
  EmptyState,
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
import { RowEnd, RowMenu, shortDate } from '@/components/table-parts';
import { useConfirm } from '@/components/confirm';
import {
  performanceApi,
  PERFORMANCE_CYCLE_STATUSES,
  type PerformanceCycle,
  type PerformanceCycleStatus,
} from '@/lib/people';
import { DateValue } from '@/components/calendar/calendar';

const TONE: Record<PerformanceCycleStatus, 'default' | 'success' | 'muted'> = {
  DRAFT: 'muted',
  ACTIVE: 'success',
  CLOSED: 'default',
};

export default function PerformanceCyclesPage() {
  const { t, locale } = useI18n();
  const principal = usePrincipal();
  const canManage = principal.permissions.includes('performance:manage') || principal.isPlatform;
  const toast = useToast();
  const confirm = useConfirm();
  const [cycles, setCycles] = useState<PerformanceCycle[]>([]);
  const [loading, setLoading] = useState(true);
  const EMPTY = { name: '', startDate: '', endDate: '', status: 'DRAFT' as PerformanceCycleStatus };
  const [form, setForm] = useState(EMPTY);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setCycles(await performanceApi.listCycles());
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  function reset() {
    setEditingId(null);
    setForm(EMPTY);
  }

  async function save() {
    if (!form.name.trim() || !form.startDate || !form.endDate) return;
    setBusy(true);
    try {
      if (editingId) {
        await performanceApi.updateCycle(editingId, {
          name: form.name.trim(),
          status: form.status,
        });
      } else {
        await performanceApi.createCycle({
          name: form.name.trim(),
          startDate: form.startDate,
          endDate: form.endDate,
          status: form.status,
        });
      }
      toast.success(t('common.saved'));
      reset();
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed');
    } finally {
      setBusy(false);
    }
  }

  async function remove(c: PerformanceCycle) {
    if (!(await confirm())) return;
    try {
      await performanceApi.removeCycle(c.id);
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
        <PageTitle
          title={t('hr.performanceCycles')}
          back={{ href: '/people/employees', label: t('nav.hr') }}
        />

        <WithSidePanel
          panel={
            canManage ? (
              <SideForm
                title={editingId ? t('hr.changeCycle') : t('hr.addCycle')}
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
                    placeholder="2026 Annual"
                  />
                </Field>
                {!editingId ? (
                  <div className="grid grid-cols-2 gap-3">
                    <Field label={t('hr.startDate')}>
                      <DateValue
                        value={form.startDate}
                        onChange={(value) => setForm({ ...form, startDate: value })}
                      />
                    </Field>
                    <Field label={t('hr.endDate')}>
                      <DateValue
                        value={form.endDate}
                        onChange={(value) => setForm({ ...form, endDate: value })}
                      />
                    </Field>
                  </div>
                ) : null}
                <Field label={t('common.status')}>
                  <Select
                    value={form.status}
                    onChange={(e) =>
                      setForm({ ...form, status: e.target.value as PerformanceCycleStatus })
                    }
                  >
                    {PERFORMANCE_CYCLE_STATUSES.map((s) => (
                      <option key={s} value={s}>
                        {t(`hr.cycleStatus.${s}`)}
                      </option>
                    ))}
                  </Select>
                </Field>
              </SideForm>
            ) : undefined
          }
        >
          <TablePanel>
            <Table>
              <THead>
                <TR>
                  <TH>{t('hr.cycles')}</TH>
                  <TH>{t('common.status')}</TH>
                  <TH>{t('hr.startDate')}</TH>
                  <TH>{t('hr.endDate')}</TH>
                  {canManage ? <TH className="w-40" aria-label={t('common.actions')} /> : null}
                </TR>
              </THead>
              <TBody>
                {cycles.map((c) => (
                  <TR key={c.id}>
                    <TD className="font-semibold">{c.name}</TD>
                    <TD>
                      <Badge tone={TONE[c.status]}>{t(`hr.cycleStatus.${c.status}`)}</Badge>
                    </TD>
                    <TD className="whitespace-nowrap">{shortDate(c.startDate, locale)}</TD>
                    <TD className="whitespace-nowrap">{shortDate(c.endDate, locale)}</TD>
                    {canManage ? (
                      <TD>
                        <RowEnd>
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => {
                              setEditingId(c.id);
                              setForm({
                                name: c.name,
                                startDate: c.startDate.slice(0, 10),
                                endDate: c.endDate.slice(0, 10),
                                status: c.status,
                              });
                            }}
                          >
                            {t('hr.change')}
                          </Button>
                          <RowMenu
                            label={t('common.actions')}
                            items={[
                              {
                                label: t('common.delete'),
                                destructive: true,
                                onSelect: () => void remove(c),
                              },
                            ]}
                          />
                        </RowEnd>
                      </TD>
                    ) : null}
                  </TR>
                ))}
                {cycles.length === 0 ? (
                  <TR>
                    <TD colSpan={canManage ? 5 : 4}>
                      <EmptyState title={t('hr.noCycles')} />
                    </TD>
                  </TR>
                ) : null}
              </TBody>
            </Table>
          </TablePanel>
        </WithSidePanel>
      </div>
    </Shell>
  );
}
