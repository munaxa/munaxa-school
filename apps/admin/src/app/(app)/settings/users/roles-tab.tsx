'use client';

import { forwardRef, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { Button, Checkbox, Field, Input, Select, cn, useToast } from '@munaxa/ui';
import { useI18n } from '@/components/i18n-provider';
import { useConfirm } from '@/components/confirm';
import { initialsOf } from '@/components/table-parts';
import { roleLine, roleName } from '@/lib/role-catalogue';
import { rolesApi, type PermissionCatalogEntry, type RoleSummary } from '@/lib/roles';
import { usersApi, type UserSummary } from '@/lib/users';
import { displayName } from './user-forms';

/** Imperative handle the tab uses to ask the editor about unsaved changes. */
interface RoleEditorHandle {
  isDirty: () => boolean;
  save: () => Promise<boolean>;
}

/**
 * Roles tab (like Work): every role as a card with how many people hold it and how much it
 * allows. The picked role opens at the side: what it is for, who has it (Take away asks first),
 * Give it to someone, and its permissions to change.
 */
export function RolesTab({
  users,
  roles,
  catalog,
  onRolesChange,
  onUserSaved,
}: {
  users: UserSummary[];
  roles: RoleSummary[];
  catalog: PermissionCatalogEntry[];
  onRolesChange: (next: RoleSummary[]) => void;
  onUserSaved: (u: UserSummary) => void;
}) {
  const toast = useToast();
  const { t, locale } = useI18n();
  const confirm = useConfirm();
  const [selectedId, setSelectedId] = useState<string | null>(roles[0]?.id ?? null);
  const [editing, setEditing] = useState(false);
  const editorRef = useRef<RoleEditorHandle>(null);
  const selected = roles.find((r) => r.id === selectedId) ?? null;

  function upsertRole(role: RoleSummary) {
    const i = roles.findIndex((r) => r.id === role.id);
    onRolesChange(i === -1 ? [...roles, role] : roles.map((r) => (r.id === role.id ? role : r)));
    setSelectedId(role.id);
  }

  /** Leaving a role with unsaved changes asks first. */
  async function pick(id: string) {
    if (id === selectedId) return;
    if (
      editing &&
      editorRef.current?.isDirty() &&
      !(await confirm({
        title: t('roles.unsavedTitle'),
        description: t('roles.unsavedBody'),
        confirmLabel: t('roles.discard'),
      }))
    )
      return;
    setEditing(false);
    setSelectedId(id);
  }

  async function createRole() {
    try {
      const role = await rolesApi.create({ nameEn: 'New role', permissions: [] });
      upsertRole(role);
      setEditing(true);
      toast.success('Role created');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to create role');
    }
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">{t('access.rolesHint')}</p>
      <div className="grid items-start gap-5 lg:grid-cols-[1fr_26rem]">
        <div className="grid gap-3 sm:grid-cols-2 2xl:grid-cols-3">
          {roles.map((r) => {
            const line = roleLine(r, locale);
            const holders = users.filter((u) => u.roles.some((x) => x.id === r.id)).length;
            return (
              <button
                key={r.id}
                type="button"
                aria-pressed={r.id === selectedId}
                onClick={() => void pick(r.id)}
                className={cn(
                  'school-panel flex flex-col gap-2 p-4 text-start transition-shadow hover:shadow-md',
                  r.id === selectedId && 'ring-2 ring-primary-800',
                )}
              >
                <span className="text-lg font-semibold">{roleName(r, locale)}</span>
                <span className="text-sm text-muted-foreground">
                  {line ?? t('access.madeBySchool')}
                </span>
                <span className="mt-auto flex flex-wrap gap-2 pt-2 text-sm">
                  <span className="whitespace-nowrap rounded-lg border border-border px-2 py-1">
                    {t(holders === 1 ? 'access.onePerson' : 'access.people').replace(
                      '{count}',
                      String(holders),
                    )}
                  </span>
                  <span className="whitespace-nowrap rounded-lg border border-border px-2 py-1">
                    {t('access.permissions').replace('{count}', String(r.permissions.length))}
                  </span>
                </span>
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => void createRole()}
            className="flex min-h-32 items-center justify-center rounded-[1.25rem] border-2 border-dashed border-border p-4 font-semibold text-muted-foreground hover:bg-secondary/40"
          >
            + {t('access.makeRole')}
          </button>
        </div>

        {selected ? (
          <aside className="school-panel space-y-5 p-5 lg:sticky lg:top-4">
            <div>
              <p className="text-sm text-muted-foreground">{t('access.role')}</p>
              <h2 className="text-xl font-semibold">{roleName(selected, locale)}</h2>
              <p className="text-sm text-muted-foreground">
                {roleLine(selected, locale) ?? t('access.madeBySchool')}
              </p>
            </div>
            {editing ? (
              <RoleEditor
                ref={editorRef}
                key={selected.id}
                role={selected}
                catalog={catalog}
                onSaved={(role) => {
                  upsertRole(role);
                  setEditing(false);
                }}
                onDeleted={(id) => {
                  onRolesChange(roles.filter((r) => r.id !== id));
                  setSelectedId(null);
                  setEditing(false);
                }}
                onClose={() => setEditing(false)}
              />
            ) : (
              <RoleHolders
                role={selected}
                users={users}
                onUserSaved={onUserSaved}
                onEdit={() => setEditing(true)}
              />
            )}
          </aside>
        ) : null}
      </div>
    </div>
  );
}

/** Who has the role, Take away (asks first), and Give it to someone. */
function RoleHolders({
  role,
  users,
  onUserSaved,
  onEdit,
}: {
  role: RoleSummary;
  users: UserSummary[];
  onUserSaved: (u: UserSummary) => void;
  onEdit: () => void;
}) {
  const toast = useToast();
  const { t, locale } = useI18n();
  const confirm = useConfirm();
  const [all, setAll] = useState(false);
  const [giveTo, setGiveTo] = useState('');
  const [busy, setBusy] = useState(false);
  const holders = users.filter((u) => u.roles.some((r) => r.id === role.id));
  const others = users.filter((u) => !u.roles.some((r) => r.id === role.id));
  const shown = all ? holders : holders.slice(0, 5);
  const name = roleName(role, locale);

  async function takeAway(u: UserSummary) {
    if (
      !(await confirm({
        title: t('access.takeAwayTitle'),
        description: t('access.takeAwayBody')
          .replace('{role}', name)
          .replace('{name}', displayName(u)),
        confirmLabel: t('access.takeAway'),
      }))
    )
      return;
    try {
      onUserSaved(
        await usersApi.setRoles(
          u.id,
          u.roles.filter((r) => r.id !== role.id).map((r) => r.id),
        ),
      );
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to save');
    }
  }

  async function give() {
    const u = users.find((x) => x.id === giveTo);
    if (!u) return;
    setBusy(true);
    try {
      onUserSaved(await usersApi.setRoles(u.id, [...u.roles.map((r) => r.id), role.id]));
      setGiveTo('');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to save');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="space-y-2">
        <p className="font-semibold">
          {t('access.whoHasIt').replace('{count}', String(holders.length))}
        </p>
        {holders.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('access.nobodyYet')}</p>
        ) : null}
        {shown.map((u) => (
          <div key={u.id} className="flex items-center justify-between gap-2">
            <span className="flex min-w-0 items-center gap-2">
              <span aria-hidden className="school-initials">
                {initialsOf(u.firstNameEn || u.email || '?', u.lastNameEn ?? '')}
              </span>
              <span className="truncate">{displayName(u)}</span>
            </span>
            <button
              type="button"
              className="shrink-0 text-sm font-semibold text-destructive hover:underline"
              onClick={() => void takeAway(u)}
            >
              {t('access.takeAway')}
            </button>
          </div>
        ))}
        {holders.length > 5 ? (
          <button
            type="button"
            className="text-sm font-medium text-primary-strong hover:underline"
            onClick={() => setAll((v) => !v)}
          >
            {all
              ? t('access.showFewer')
              : t('access.more').replace('{count}', String(holders.length - 5))}
          </button>
        ) : null}
      </div>
      <div className="space-y-2">
        <Field label={t('access.giveTo')}>
          <Select value={giveTo} onChange={(e) => setGiveTo(e.target.value)}>
            <option value="">{t('access.pickPerson')}</option>
            {others.map((u) => (
              <option key={u.id} value={u.id}>
                {displayName(u)}
                {u.email ? ` · ${u.email}` : ''}
              </option>
            ))}
          </Select>
        </Field>
        <Button className="w-full" onClick={() => void give()} disabled={!giveTo || busy}>
          {t('access.giveRole')}
        </Button>
      </div>
      <Button variant="outline" className="w-full" onClick={onEdit}>
        {t('access.changeAllows')}
      </Button>
    </div>
  );
}

function titleCase(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

const RoleEditor = forwardRef<
  RoleEditorHandle,
  {
    role: RoleSummary;
    catalog: PermissionCatalogEntry[];
    onSaved: (r: RoleSummary) => void;
    onDeleted: (id: string) => void;
    onClose: () => void;
  }
>(function RoleEditor({ role, catalog, onSaved, onDeleted, onClose }, ref) {
  const toast = useToast();
  const { t } = useI18n();
  const confirm = useConfirm();
  const [nameEn, setNameEn] = useState(role.nameEn ?? role.key);
  const [nameAr, setNameAr] = useState(role.nameAr ?? '');
  const [selected, setSelected] = useState<Set<string>>(new Set(role.permissions));
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [cloning, setCloning] = useState(false);

  const grouped = useMemo(() => {
    const m = new Map<string, PermissionCatalogEntry[]>();
    for (const p of catalog) {
      const arr = m.get(p.category) ?? [];
      arr.push(p);
      m.set(p.category, arr);
    }
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [catalog]);

  const dirty =
    nameEn !== (role.nameEn ?? role.key) ||
    nameAr !== (role.nameAr ?? '') ||
    selected.size !== role.permissions.length ||
    role.permissions.some((p) => !selected.has(p));

  function toggle(key: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  function toggleGroup(entries: PermissionCatalogEntry[], on: boolean) {
    setSelected((prev) => {
      const next = new Set(prev);
      for (const e of entries) {
        if (on) next.add(e.key);
        else next.delete(e.key);
      }
      return next;
    });
  }

  async function save(): Promise<boolean> {
    setSaving(true);
    try {
      const updated = await rolesApi.update(role.id, {
        nameEn,
        nameAr,
        permissions: [...selected],
      });
      onSaved(updated);
      toast.success('Role saved');
      return true;
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to save');
      return false;
    } finally {
      setSaving(false);
    }
  }

  useImperativeHandle(ref, () => ({
    isDirty: () => dirty,
    save,
  }));

  async function cloneRole() {
    setCloning(true);
    try {
      const cloned = await rolesApi.create({
        nameEn: `${role.nameEn || role.key} (Copy)`,
        ...(role.nameAr ? { nameAr: `${role.nameAr} (نسخة)` } : {}),
        permissions: role.permissions,
      });
      onSaved(cloned);
      toast.success('Role cloned — edit its permissions below');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to clone role');
    } finally {
      setCloning(false);
    }
  }

  async function remove() {
    if (!(await confirm({ description: `Delete the “${nameEn}” role? This cannot be undone.` })))
      return;
    setDeleting(true);
    try {
      await rolesApi.remove(role.id);
      onDeleted(role.id);
      toast.success('Role deleted');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to delete');
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" size="sm" onClick={() => void cloneRole()} disabled={cloning}>
          {cloning ? t('roles.cloning') : t('roles.clone')}
        </Button>
        {!role.isSystem ? (
          <Button variant="outline" size="sm" onClick={() => void remove()} disabled={deleting}>
            {t('common.delete')}
          </Button>
        ) : null}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t('roles.nameEn')}>
          <Input value={nameEn} onChange={(e) => setNameEn(e.target.value)} />
        </Field>
        <Field label={t('roles.nameAr')}>
          <Input value={nameAr} onChange={(e) => setNameAr(e.target.value)} dir="rtl" />
        </Field>
      </div>

      {role.isSystem ? (
        <p className="rounded-lg border border-border bg-secondary/30 p-2 text-xs text-muted-foreground">
          {t('roles.builtInNote')}
        </p>
      ) : null}

      <div className="space-y-4">
        {grouped.map(([category, entries]) => {
          const allOn = entries.every((e) => selected.has(e.key));
          return (
            <div key={category} className="space-y-2">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold">{titleCase(category)}</h3>
                <button
                  type="button"
                  className="text-xs text-primary-strong hover:underline"
                  onClick={() => toggleGroup(entries, !allOn)}
                >
                  {allOn ? t('roles.clear') : t('roles.selectAll')}
                </button>
              </div>
              <div className="grid gap-1.5">
                {entries.map((p) => (
                  <label
                    key={p.key}
                    className="flex cursor-pointer items-start gap-2 rounded-md border border-border p-2 text-sm hover:bg-secondary/40"
                  >
                    <Checkbox
                      className="mt-0.5"
                      checked={selected.has(p.key)}
                      onChange={() => toggle(p.key)}
                    />
                    <span>{p.description ?? p.key}</span>
                  </label>
                ))}
              </div>
            </div>
          );
        })}
      </div>
      <div className="sticky bottom-0 flex gap-2 bg-card py-3">
        <Button className="flex-1" onClick={() => void save()} disabled={!dirty || saving}>
          {saving ? t('common.saving') : t('common.saveChanges')}
        </Button>
        <Button variant="outline" onClick={onClose}>
          {t('common.cancel')}
        </Button>
      </div>
    </div>
  );
});
