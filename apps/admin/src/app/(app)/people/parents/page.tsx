'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Shell } from '@/components/shell';
import { useI18n } from '@/components/i18n-provider';
import { useGridLabels } from '@/components/grid-labels';
import { useConfirm } from '@/components/confirm';
import { AppAccessButton } from '@/components/app-access';
import { parentsApi, type CreateParentInput, type Parent } from '@/lib/people';
import { ParentProfileDialog, ParentEditDialog } from '@/components/domain';
import { PersonCell, RowEnd, initialsOf } from '@/components/table-parts';
import { useScrollLock } from '@/components/scroll-lock';
import { Button, Dialog, EmptyState, Field, Input, PageHeader, type ColumnDef } from '@munaxa/ui';
import { SchoolGrid } from '@/components/school-grid';

const EMPTY: CreateParentInput = {
  firstNameEn: '',
  lastNameEn: '',
  firstNameAr: '',
  lastNameAr: '',
  phone: '',
  phoneAlt: '',
  email: '',
  nationalId: '',
  occupation: '',
};

export default function ParentsPage() {
  const { t } = useI18n();
  const confirm = useConfirm();
  const labels = useGridLabels();
  const [parents, setParents] = useState<Parent[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [viewing, setViewing] = useState<Parent | null>(null);
  const [editing, setEditing] = useState<Parent | null>(null);
  const [adding, setAdding] = useState(false);
  useScrollLock(adding);

  const load = useCallback(async () => {
    try {
      setParents(await parentsApi.list());
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load parents');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function remove(id: string) {
    if (!(await confirm())) return;
    try {
      await parentsApi.remove(id);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Delete failed');
    }
  }

  const columns = useMemo<ColumnDef<Parent>[]>(
    () => [
      {
        id: 'name',
        header: t('table.parent'),
        value: (p) => `${p.firstNameEn} ${p.lastNameEn}`,
        sortable: true,
        rowHeader: true,
        multiline: true,
        width: 240,
        cell: (p) => (
          <PersonCell
            initials={initialsOf(p.firstNameEn, p.lastNameEn)}
            name={`${p.firstNameEn} ${p.lastNameEn}`}
            sub={`${p.firstNameAr} ${p.lastNameAr}`}
            subDir="rtl"
            onOpen={() => setViewing(p)}
          />
        ),
      },
      {
        id: 'phone',
        header: t('common.phone'),
        value: (p) => p.phone ?? '',
        sortable: true,
        cell: (p) => (
          <span className="tabular-nums" dir="ltr">
            {p.phone || '—'}
          </span>
        ),
      },
      {
        id: 'phoneAlt',
        header: t('common.phoneAlt'),
        value: (p) => p.phoneAlt ?? '',
        sortable: true,
        cell: (p) => (
          <span className="tabular-nums" dir="ltr">
            {p.phoneAlt || '—'}
          </span>
        ),
      },
      {
        id: 'email',
        header: t('common.email'),
        value: (p) => p.email ?? '',
        sortable: true,
        cell: (p) => (
          <span className="tabular-nums" dir="ltr">
            {p.email || '—'}
          </span>
        ),
      },
      {
        id: 'nationalId',
        header: t('people.nationalId'),
        value: (p) => p.nationalId ?? '',
        sortable: true,
        cell: (p) => <span className="tabular-nums">{p.nationalId || '—'}</span>,
      },
      {
        id: 'occupation',
        header: t('people.occupation'),
        value: (p) => p.occupation ?? '',
        sortable: true,
        cell: (p) => p.occupation || '—',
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
        <PageHeader
          title={t('nav.parents')}
          actions={<Button onClick={() => setAdding(true)}>{t('people.addParent')}</Button>}
        />
        {error ? (
          <p className="text-sm text-destructive" role="alert">
            {error}
          </p>
        ) : null}

        <SchoolGrid
          rows={parents}
          columns={columns}
          getRowId={(p) => p.id}
          getRowLabel={(p) => `${p.firstNameEn} ${p.lastNameEn}`}
          labels={labels}
          aria-label={t('nav.parents')}
          emptyState={<EmptyState title={t('people.noParents')} />}
          rowHeight={56}
          // The name opens the profile, so the row keeps only Edit (owner, 28 Dec 2026).
          rowActionsWidth={96}
          rowActions={(p) => (
            <RowEnd>
              <Button variant="outline" size="sm" onClick={() => setEditing(p)}>
                {t('common.edit')}
              </Button>
            </RowEnd>
          )}
        />
      </div>
      {/* Add parent: a button that opens a styled dialog, not a form box on the page
          (owner, 28 Dec 2026). */}
      <Dialog
        open={adding}
        onClose={() => setAdding(false)}
        title={t('people.addParent')}
        className="max-h-[90dvh] max-w-2xl overflow-y-auto overscroll-contain"
      >
        <ParentForm
          onDone={async () => {
            setAdding(false);
            await load();
          }}
          onCancel={() => setAdding(false)}
          onError={setError}
        />
      </Dialog>
      {viewing ? (
        <ParentProfileDialog
          parent={viewing}
          onClose={() => setViewing(null)}
          onEdit={() => {
            setEditing(viewing);
            setViewing(null);
          }}
          extraActions={
            <>
              <AppAccessButton
                kind="parents"
                recordId={viewing.id}
                hasAccess={Boolean(viewing.userId)}
                defaultEmail={viewing.email}
              />
              <Button
                variant="outline"
                size="sm"
                className="text-destructive"
                onClick={() => {
                  const id = viewing.id;
                  setViewing(null);
                  void remove(id);
                }}
              >
                {t('common.delete')}
              </Button>
            </>
          }
        />
      ) : null}
      {editing ? (
        <ParentEditDialog
          parent={editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            void load();
          }}
        />
      ) : null}
    </Shell>
  );
}

function ParentForm({
  onDone,
  onCancel,
  onError,
}: {
  onDone: () => Promise<void>;
  onCancel: () => void;
  onError: (m: string) => void;
}) {
  const { t } = useI18n();
  const [form, setForm] = useState<CreateParentInput>(EMPTY);
  const [busy, setBusy] = useState(false);

  function set<K extends keyof CreateParentInput>(key: K, value: CreateParentInput[K]) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const payload: CreateParentInput = {
        firstNameEn: form.firstNameEn,
        lastNameEn: form.lastNameEn,
        firstNameAr: form.firstNameAr,
        lastNameAr: form.lastNameAr,
        phone: form.phone,
      };
      if (form.phoneAlt) payload.phoneAlt = form.phoneAlt;
      if (form.email) payload.email = form.email;
      if (form.nationalId) payload.nationalId = form.nationalId;
      if (form.occupation) payload.occupation = form.occupation;
      await parentsApi.create(payload);
      setForm(EMPTY);
      await onDone();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Create failed');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={(e) => void submit(e)} className="grid gap-3 pb-4 sm:grid-cols-2">
      <Field label={t('common.firstNameEn')} htmlFor="parent-firstNameEn">
        <Input
          id="parent-firstNameEn"
          placeholder={t('common.firstNameEn')}
          value={form.firstNameEn}
          onChange={(e) => set('firstNameEn', e.target.value)}
          required
        />
      </Field>
      <Field label={t('common.lastNameEn')} htmlFor="parent-lastNameEn">
        <Input
          id="parent-lastNameEn"
          placeholder={t('common.lastNameEn')}
          value={form.lastNameEn}
          onChange={(e) => set('lastNameEn', e.target.value)}
          required
        />
      </Field>
      <Field label="الاسم (AR)" htmlFor="parent-firstNameAr">
        <Input
          id="parent-firstNameAr"
          placeholder="الاسم (AR)"
          value={form.firstNameAr}
          onChange={(e) => set('firstNameAr', e.target.value)}
          required
          dir="rtl"
        />
      </Field>
      <Field label="العائلة (AR)" htmlFor="parent-lastNameAr">
        <Input
          id="parent-lastNameAr"
          placeholder="العائلة (AR)"
          value={form.lastNameAr}
          onChange={(e) => set('lastNameAr', e.target.value)}
          required
          dir="rtl"
        />
      </Field>
      <Field label={t('common.phone')} htmlFor="parent-phone">
        <Input
          id="parent-phone"
          placeholder={t('common.phone')}
          value={form.phone ?? ''}
          onChange={(e) => set('phone', e.target.value)}
          dir="ltr"
          required
        />
      </Field>
      <Field label={t('common.phoneAlt')} htmlFor="parent-phoneAlt">
        <Input
          id="parent-phoneAlt"
          placeholder={t('common.phoneAlt')}
          value={form.phoneAlt ?? ''}
          onChange={(e) => set('phoneAlt', e.target.value)}
          dir="ltr"
        />
      </Field>
      <Field label={t('common.email')} htmlFor="parent-email">
        <Input
          id="parent-email"
          type="email"
          placeholder={t('common.email')}
          value={form.email ?? ''}
          onChange={(e) => set('email', e.target.value)}
          dir="ltr"
        />
      </Field>
      <Field label={t('people.nationalId')} htmlFor="parent-nationalId">
        <Input
          id="parent-nationalId"
          placeholder={t('people.nationalId')}
          value={form.nationalId ?? ''}
          onChange={(e) => set('nationalId', e.target.value)}
        />
      </Field>
      <Field label={t('people.occupation')} htmlFor="parent-occupation" className="sm:col-span-2">
        <Input
          id="parent-occupation"
          placeholder={t('people.occupation')}
          value={form.occupation ?? ''}
          onChange={(e) => set('occupation', e.target.value)}
        />
      </Field>
      <div className="flex justify-end gap-2 pt-2 sm:col-span-2">
        <Button type="button" variant="outline" onClick={onCancel} disabled={busy}>
          {t('common.cancel')}
        </Button>
        <Button type="submit" disabled={busy}>
          {busy ? t('common.adding') : t('people.addParentButton')}
        </Button>
      </div>
    </form>
  );
}
