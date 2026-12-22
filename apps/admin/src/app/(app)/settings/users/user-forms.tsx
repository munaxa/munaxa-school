'use client';

import { useEffect, useState } from 'react';
import { Button, Checkbox, Field, Input, useToast } from '@munaxa/ui';
import { useI18n } from '@/components/i18n-provider';
import { roleName } from '@/lib/role-catalogue';
import { usersApi, type LinkCandidate, type SignInDelivery, type UserSummary } from '@/lib/users';
import type { RoleSummary } from '@/lib/roles';

/** A person's name for the Users and roles page: English name, else email, else id. */
export function displayName(u: UserSummary): string {
  return [u.firstNameEn, u.lastNameEn].filter(Boolean).join(' ').trim() || u.email || u.id;
}

export function arabicName(u: UserSummary): string {
  return [u.firstNameAr, u.lastNameAr].filter(Boolean).join(' ').trim();
}

/** Ticks for the ready-made roles, used when making a new user. */
function RoleTicks({
  roles,
  selected,
  onToggle,
}: {
  roles: RoleSummary[];
  selected: Set<string>;
  onToggle: (id: string) => void;
}) {
  const { locale } = useI18n();
  return (
    <div className="flex flex-wrap gap-2">
      {roles.map((r) => {
        const on = selected.has(r.id);
        return (
          <button
            key={r.id}
            type="button"
            aria-pressed={on}
            onClick={() => onToggle(r.id)}
            className={
              on
                ? 'rounded-full border border-primary-800 bg-primary-800 px-3 py-1 text-sm font-medium text-white'
                : 'rounded-full border border-border bg-card px-3 py-1 text-sm font-medium hover:bg-secondary/50'
            }
          >
            {roleName(r, locale)}
          </button>
        );
      })}
    </div>
  );
}

/** The New user form, in a side panel beside the people table (owner's School look). */
export function CreateUser({
  roles,
  onCancel,
  onCreated,
}: {
  roles: RoleSummary[];
  onCancel: () => void;
  onCreated: (user: UserSummary, delivery: SignInDelivery) => void;
}) {
  const toast = useToast();
  const { t } = useI18n();
  const [email, setEmail] = useState('');
  const [username, setUsername] = useState('');
  const [firstNameEn, setFirstNameEn] = useState('');
  const [lastNameEn, setLastNameEn] = useState('');
  const [phone, setPhone] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  // Records with this email the account could be connected to. Their emails are set by the
  // registrar or HR, so nothing is connected unless the administrator ticks it here.
  const [candidates, setCandidates] = useState<LinkCandidate[]>([]);
  const [confirmed, setConfirmed] = useState<Set<string>>(new Set());

  const roleKey = [...selected].sort().join(',');
  useEffect(() => {
    const address = email.trim();
    setCandidates([]);
    setConfirmed(new Set());
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address) || roleKey === '') return;
    let live = true;
    const timer = setTimeout(() => {
      usersApi
        .linkCandidates(address, roleKey.split(','))
        .then((found) => {
          if (live) setCandidates(found);
        })
        .catch(() => undefined);
    }, 400);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [email, roleKey]);

  function flip(set: Set<string>, key: string): Set<string> {
    const next = new Set(set);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    return next;
  }

  async function submit() {
    if (!email.trim()) return;
    setBusy(true);
    try {
      const created = await usersApi.create({
        email: email.trim(),
        ...(username.trim() ? { username: username.trim() } : {}),
        ...(firstNameEn.trim() ? { firstNameEn: firstNameEn.trim() } : {}),
        ...(lastNameEn.trim() ? { lastNameEn: lastNameEn.trim() } : {}),
        ...(phone.trim() ? { phone: phone.trim() } : {}),
        roleIds: [...selected],
        ...(confirmed.size > 0 ? { linkRecords: [...confirmed] } : {}),
      });
      onCreated(created.user, created);
      toast.success('User created');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to create user');
    } finally {
      setBusy(false);
    }
  }

  return (
    <aside className="school-panel space-y-4 p-5">
      <div>
        <h2 className="text-lg font-semibold">{t('users.newUser')}</h2>
        <p className="text-sm text-muted-foreground">{t('users.newUserDesc')}</p>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label={t('users.firstName')}>
          <Input value={firstNameEn} onChange={(e) => setFirstNameEn(e.target.value)} />
        </Field>
        <Field label={t('users.lastName')}>
          <Input value={lastNameEn} onChange={(e) => setLastNameEn(e.target.value)} />
        </Field>
      </div>
      <Field label={t('common.email')}>
        <Input
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder={t('users.emailPlaceholder')}
        />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label={t('users.usernameOptional')}>
          <Input
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            placeholder={t('users.usernamePlaceholder')}
            autoComplete="off"
          />
        </Field>
        <Field label={t('common.phone')}>
          <Input value={phone} onChange={(e) => setPhone(e.target.value)} />
        </Field>
      </div>
      <div className="space-y-2">
        <p className="text-sm font-medium">{t('users.rolesHeading')}</p>
        <RoleTicks
          roles={roles}
          selected={selected}
          onToggle={(id) => setSelected((prev) => flip(prev, id))}
        />
      </div>
      {candidates.length > 0 ? (
        <div className="space-y-2">
          <p className="text-sm font-medium">{t('users.linkHeading')}</p>
          <p className="text-sm text-muted-foreground">{t('users.linkExplain')}</p>
          {candidates.map((c) => {
            const key = `${c.kind}:${c.id}`;
            return (
              <label
                key={key}
                className="flex cursor-pointer items-center gap-2 rounded-lg border border-border p-2 text-sm hover:bg-secondary/40"
              >
                <Checkbox
                  checked={confirmed.has(key)}
                  onChange={() => setConfirmed((prev) => flip(prev, key))}
                />
                <span className="flex-1">
                  {t(`users.linkTo.${c.kind}`)} <span className="font-medium">{c.name}</span>
                </span>
              </label>
            );
          })}
        </div>
      ) : null}
      <div className="flex gap-2">
        <Button className="flex-1" onClick={() => void submit()} disabled={busy || !email.trim()}>
          {busy ? t('common.creating') : t('users.createUser')}
        </Button>
        <Button variant="outline" onClick={onCancel}>
          {t('common.cancel')}
        </Button>
      </div>
    </aside>
  );
}

/** Change a person's name, email, phone and username, opened from their page. */
export function DetailsForm({
  user,
  onSaved,
  onCancel,
}: {
  user: UserSummary;
  onSaved: (u: UserSummary) => void;
  onCancel: () => void;
}) {
  const toast = useToast();
  const { t } = useI18n();
  // No email: they sign in with their employee number, and no address can be added (ADR, 2 Dec).
  const withoutEmail = user.email === null;
  const [email, setEmail] = useState(user.email ?? '');
  const [firstNameEn, setFirstNameEn] = useState(user.firstNameEn ?? '');
  const [lastNameEn, setLastNameEn] = useState(user.lastNameEn ?? '');
  const [firstNameAr, setFirstNameAr] = useState(user.firstNameAr ?? '');
  const [lastNameAr, setLastNameAr] = useState(user.lastNameAr ?? '');
  const [username, setUsername] = useState(user.username ?? '');
  const [phone, setPhone] = useState(user.phone ?? '');
  const [saving, setSaving] = useState(false);

  async function save() {
    setSaving(true);
    try {
      const updated = await usersApi.update(user.id, {
        ...(!withoutEmail && email.trim() !== user.email ? { email: email.trim() } : {}),
        firstNameEn,
        lastNameEn,
        firstNameAr,
        lastNameAr,
        username,
        phone,
      });
      onSaved(updated);
      toast.success('User saved');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to save');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-3">
        <Field label={t('users.firstName')}>
          <Input value={firstNameEn} onChange={(e) => setFirstNameEn(e.target.value)} />
        </Field>
        <Field label={t('users.lastName')}>
          <Input value={lastNameEn} onChange={(e) => setLastNameEn(e.target.value)} />
        </Field>
        <Field label={t('users.firstNameAr')}>
          <Input value={firstNameAr} onChange={(e) => setFirstNameAr(e.target.value)} dir="rtl" />
        </Field>
        <Field label={t('users.lastNameAr')}>
          <Input value={lastNameAr} onChange={(e) => setLastNameAr(e.target.value)} dir="rtl" />
        </Field>
      </div>
      <Field label={t('common.email')}>
        <Input
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder={withoutEmail ? t('users.noEmail') : t('users.emailPlaceholder')}
          disabled={withoutEmail}
        />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label={t('users.username')}>
          <Input
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            autoComplete="off"
          />
        </Field>
        <Field label={t('common.phone')}>
          <Input value={phone} onChange={(e) => setPhone(e.target.value)} />
        </Field>
      </div>
      <div className="flex gap-2">
        <Button className="flex-1" onClick={() => void save()} disabled={saving}>
          {saving ? t('common.saving') : t('common.saveChanges')}
        </Button>
        <Button variant="outline" onClick={onCancel}>
          {t('common.cancel')}
        </Button>
      </div>
    </div>
  );
}
