'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Checkbox,
  Field,
  Input,
  Select,
  cn,
  useToast,
} from '@munaxa/ui';
import { Shell } from '@/components/shell';
import { useI18n } from '@/components/i18n-provider';
import { SignInNotice } from '@/components/app-access';
import {
  usersApi,
  type LinkCandidate,
  type SignInDelivery,
  type UserStatus,
  type UserSummary,
} from '@/lib/users';
import { rolesApi, type RoleSummary } from '@/lib/roles';

const STATUS_TONE: Record<UserStatus, 'success' | 'warning' | 'danger' | 'muted'> = {
  ACTIVE: 'success',
  INVITED: 'muted',
  SUSPENDED: 'warning',
  DISABLED: 'danger',
};

function displayName(u: UserSummary): string {
  return [u.firstNameEn, u.lastNameEn].filter(Boolean).join(' ').trim() || u.email || u.id;
}

export default function UsersPage() {
  return (
    <Shell>
      <UsersAdmin />
    </Shell>
  );
}

function UsersAdmin() {
  const toast = useToast();
  const { t } = useI18n();
  const [users, setUsers] = useState<UserSummary[]>([]);
  const [roles, setRoles] = useState<RoleSummary[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<{ email: string | null; delivery: SignInDelivery } | null>(
    null,
  );

  const load = useCallback(async () => {
    try {
      const [u, r] = await Promise.all([usersApi.list(), rolesApi.list()]);
      setUsers(u);
      setRoles(r);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to load users');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    void load();
  }, [load]);

  const selected = users.find((u) => u.id === selectedId) ?? null;

  function upsertUser(u: UserSummary) {
    setUsers((prev) => {
      const i = prev.findIndex((x) => x.id === u.id);
      if (i === -1) return [u, ...prev];
      const next = [...prev];
      next[i] = u;
      return next;
    });
  }

  if (loading) return <p className="text-sm text-muted-foreground">{t('users.loadingUsers')}</p>;

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <header className="flex items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-semibold">{t('users.title')}</h1>
          <p className="text-sm text-muted-foreground">{t('users.subtitle')}</p>
        </div>
        <Button
          onClick={() => {
            setCreating(true);
            setSelectedId(null);
          }}
        >
          {t('users.newUser')}
        </Button>
      </header>

      {notice ? (
        <SignInNotice
          email={notice.email}
          delivery={notice.delivery}
          onDismiss={() => setNotice(null)}
        />
      ) : null}

      <div className="grid gap-6 lg:grid-cols-[1fr_1.3fr]">
        <Card className="h-fit">
          <CardContent className="p-2">
            {users.length === 0 ? (
              <p className="p-3 text-sm text-muted-foreground">{t('users.noUsers')}</p>
            ) : (
              <ul className="space-y-0.5">
                {users.map((u) => (
                  <li key={u.id}>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedId(u.id);
                        setCreating(false);
                      }}
                      className={cn(
                        'flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-start text-sm transition',
                        u.id === selectedId && !creating
                          ? 'bg-secondary/80 text-foreground'
                          : 'text-muted-foreground hover:bg-secondary/50 hover:text-foreground',
                      )}
                    >
                      <span className="min-w-0">
                        <span className="block truncate font-medium text-foreground">
                          {displayName(u)}
                        </span>
                        <span className="block truncate text-xs">
                          {u.email ?? t('users.noEmail')}
                        </span>
                      </span>
                      <Badge tone={STATUS_TONE[u.status]}>{u.status.toLowerCase()}</Badge>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        {creating ? (
          <CreateUser
            roles={roles}
            onCancel={() => setCreating(false)}
            onCreated={(u, delivery) => {
              upsertUser(u);
              setCreating(false);
              setSelectedId(u.id);
              setNotice({ email: u.email, delivery });
            }}
          />
        ) : selected ? (
          <UserEditor
            key={selected.id}
            user={selected}
            roles={roles}
            onSaved={upsertUser}
            onNotice={(delivery) => setNotice({ email: selected.email, delivery })}
          />
        ) : (
          <Card>
            <CardContent className="pt-6 text-sm text-muted-foreground">
              {t('users.selectOrCreate')}
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  );
}

function RoleCheckboxes({
  roles,
  selected,
  onToggle,
}: {
  roles: RoleSummary[];
  selected: Set<string>;
  onToggle: (id: string) => void;
}) {
  const { t } = useI18n();
  return (
    <div className="grid gap-1.5 sm:grid-cols-2">
      {roles.map((r) => (
        <label
          key={r.id}
          className="flex cursor-pointer items-center gap-2 rounded-md border border-border p-2 text-sm hover:bg-secondary/40"
        >
          <Checkbox checked={selected.has(r.id)} onChange={() => onToggle(r.id)} />
          <span className="flex-1">{r.nameEn || r.key}</span>
          {r.isSystem ? (
            <Badge tone="muted">{t('common.system')}</Badge>
          ) : (
            <Badge tone="default">{t('common.custom')}</Badge>
          )}
        </label>
      ))}
    </div>
  );
}

function CreateUser({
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

  function toggleLink(key: string) {
    setConfirmed((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  function toggle(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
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
    <Card>
      <CardHeader>
        <CardTitle>{t('users.newUser')}</CardTitle>
        <CardDescription>{t('users.newUserDesc')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={t('common.email')}>
            <Input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder={t('users.emailPlaceholder')}
            />
          </Field>
          <Field label={t('users.usernameOptional')}>
            <Input
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder={t('users.usernamePlaceholder')}
              autoComplete="off"
            />
          </Field>
          <Field label={t('users.firstName')}>
            <Input value={firstNameEn} onChange={(e) => setFirstNameEn(e.target.value)} />
          </Field>
          <Field label={t('users.lastName')}>
            <Input value={lastNameEn} onChange={(e) => setLastNameEn(e.target.value)} />
          </Field>
          <Field label={t('common.phone')}>
            <Input value={phone} onChange={(e) => setPhone(e.target.value)} />
          </Field>
        </div>
        <div className="space-y-2">
          <h3 className="font-display text-sm font-semibold">{t('users.rolesHeading')}</h3>
          <RoleCheckboxes roles={roles} selected={selected} onToggle={toggle} />
        </div>
        {candidates.length > 0 ? (
          <div className="space-y-2">
            <h3 className="font-display text-sm font-semibold">{t('users.linkHeading')}</h3>
            <p className="text-sm text-muted-foreground">{t('users.linkExplain')}</p>
            {candidates.map((c) => {
              const key = `${c.kind}:${c.id}`;
              return (
                <label
                  key={key}
                  className="flex cursor-pointer items-center gap-2 rounded-md border border-border p-2 text-sm hover:bg-secondary/40"
                >
                  <Checkbox checked={confirmed.has(key)} onChange={() => toggleLink(key)} />
                  <span className="flex-1">
                    {t(`users.linkTo.${c.kind}`)} <span className="font-medium">{c.name}</span>
                  </span>
                </label>
              );
            })}
          </div>
        ) : null}
        <div className="flex justify-end gap-2">
          <Button variant="outline" size="sm" onClick={onCancel}>
            {t('common.cancel')}
          </Button>
          <Button size="sm" onClick={() => void submit()} disabled={busy || !email.trim()}>
            {busy ? t('common.creating') : t('users.createUser')}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

function UserEditor({
  user,
  roles,
  onSaved,
  onNotice,
}: {
  user: UserSummary;
  roles: RoleSummary[];
  onSaved: (u: UserSummary) => void;
  onNotice: (delivery: SignInDelivery) => void;
}) {
  const toast = useToast();
  const { t } = useI18n();
  const [status, setStatus] = useState<UserStatus>(user.status);
  // No email: they sign in with their employee number, and no address can be added (ADR, 2 Dec).
  const withoutEmail = user.email === null;
  const [email, setEmail] = useState(user.email ?? '');
  const [firstNameEn, setFirstNameEn] = useState(user.firstNameEn ?? '');
  const [lastNameEn, setLastNameEn] = useState(user.lastNameEn ?? '');
  const [firstNameAr, setFirstNameAr] = useState(user.firstNameAr ?? '');
  const [lastNameAr, setLastNameAr] = useState(user.lastNameAr ?? '');
  const [username, setUsername] = useState(user.username ?? '');
  const [phone, setPhone] = useState(user.phone ?? '');
  const [selected, setSelected] = useState<Set<string>>(new Set(user.roles.map((r) => r.id)));
  const [saving, setSaving] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [inviting, setInviting] = useState(false);
  const [coding, setCoding] = useState(false);
  // Invited to Munaxa and never signed in: the invitation can be sent again.
  const awaitingMunaxa = user.status === 'INVITED' && !user.munaxaLinked;

  const rolesDirty =
    selected.size !== user.roles.length || user.roles.some((r) => !selected.has(r.id));
  const profileDirty =
    (!withoutEmail && email.trim() !== user.email) ||
    firstNameEn !== (user.firstNameEn ?? '') ||
    lastNameEn !== (user.lastNameEn ?? '') ||
    firstNameAr !== (user.firstNameAr ?? '') ||
    lastNameAr !== (user.lastNameAr ?? '') ||
    username !== (user.username ?? '') ||
    phone !== (user.phone ?? '');
  const dirty = status !== user.status || rolesDirty || profileDirty;

  function toggle(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function save() {
    setSaving(true);
    try {
      let updated = user;
      if (status !== user.status || profileDirty) {
        updated = await usersApi.update(user.id, {
          ...(status !== user.status ? { status } : {}),
          ...(!withoutEmail && email.trim() !== user.email ? { email: email.trim() } : {}),
          firstNameEn,
          lastNameEn,
          firstNameAr,
          lastNameAr,
          username,
          phone,
        });
      }
      if (rolesDirty) updated = await usersApi.setRoles(user.id, [...selected]);
      onSaved(updated);
      toast.success('User saved');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to save');
    } finally {
      setSaving(false);
    }
  }

  async function reset() {
    setResetting(true);
    try {
      onNotice(await usersApi.resetPassword(user.id));
      toast.success('Password reset');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to reset password');
    } finally {
      setResetting(false);
    }
  }

  /** No email: a one-time setup code, or adding them to Munaxa again if that did not happen. */
  async function setupCode() {
    setCoding(true);
    try {
      if (!user.munaxaLinked) {
        onNotice(await usersApi.addWithoutEmailAgain(user.id));
      } else {
        onNotice({ setupCode: await usersApi.setupCode(user.id) });
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to give a setup code');
    } finally {
      setCoding(false);
    }
  }

  async function resendInvitation() {
    setInviting(true);
    try {
      onNotice(await usersApi.resendInvitation(user.id));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to send the invitation');
    } finally {
      setInviting(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <CardTitle>{displayName(user)}</CardTitle>
            <CardDescription>
              {user.email ?? t('users.noEmail')}
              {user.username ? (
                <span className="ms-2 font-mono text-xs">@{user.username}</span>
              ) : null}
              {user.lastNameAr || user.firstNameAr ? (
                <span className="ms-2" dir="rtl">
                  {[user.firstNameAr, user.lastNameAr].filter(Boolean).join(' ')}
                </span>
              ) : null}
              {' · '}
              {user.lastLoginAt
                ? `${t('users.lastLogin')} ${new Date(user.lastLoginAt).toLocaleDateString('en-GB')}`
                : t('users.neverLoggedIn')}
            </CardDescription>
          </div>
          <div className="flex flex-wrap gap-2">
            {withoutEmail ? (
              <Button
                variant="outline"
                size="sm"
                onClick={() => void setupCode()}
                disabled={coding}
              >
                {user.munaxaLinked ? t('users.setupCode') : t('users.addAtMunaxa')}
              </Button>
            ) : awaitingMunaxa ? (
              <Button
                variant="outline"
                size="sm"
                onClick={() => void resendInvitation()}
                disabled={inviting}
                title={t('users.awaitingMunaxa')}
              >
                {t('users.resendInvitation')}
              </Button>
            ) : (
              <Button variant="outline" size="sm" onClick={() => void reset()} disabled={resetting}>
                {t('users.resetPassword')}
              </Button>
            )}
            <Button size="sm" onClick={() => void save()} disabled={!dirty || saving}>
              {saving ? t('common.saving') : t('common.saveChanges')}
            </Button>
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-5">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={t('common.email')}>
            <Input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder={withoutEmail ? t('users.noEmail') : t('users.emailPlaceholder')}
              disabled={withoutEmail}
            />
          </Field>
          <Field label={t('common.phone')}>
            <Input value={phone} onChange={(e) => setPhone(e.target.value)} />
          </Field>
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
          <Field label={t('users.username')}>
            <Input
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              autoComplete="off"
            />
          </Field>
        </div>
        <Field label={t('common.status')}>
          <Select value={status} onChange={(e) => setStatus(e.target.value as UserStatus)}>
            <option value="ACTIVE">{t('common.active')}</option>
            <option value="SUSPENDED">{t('common.suspended')}</option>
            <option value="DISABLED">{t('common.disabled')}</option>
            {user.status === 'INVITED' ? (
              <option value="INVITED">{t('common.invited')}</option>
            ) : null}
          </Select>
        </Field>
        <div className="space-y-2">
          <h3 className="font-display text-sm font-semibold">{t('users.rolesHeading')}</h3>
          <RoleCheckboxes roles={roles} selected={selected} onToggle={toggle} />
        </div>
      </CardContent>
    </Card>
  );
}
