'use client';

import { useState } from 'react';
import { useI18n } from '@/components/i18n-provider';
import { useConfirm } from '@/components/confirm';
import { RowEnd, RowMenu } from '@/components/table-parts';
import {
  Button,
  EmptyState,
  Field,
  Input,
  TBody,
  TD,
  TH,
  THead,
  TR,
  Table,
  useToast,
} from '@munaxa/ui';
import { leaveApi, type LeaveType } from '@/lib/people';

/**
 * Leave types (annual, sick…) with their days a year and approval steps. Setup done once, so it
 * lives in HR > HR settings (owner, 28 Dec 2026), with the form in a side panel.
 */
export function LeaveTypes({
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
