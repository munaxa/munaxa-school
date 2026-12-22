'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { Badge, Button, Spinner, Switch, useToast } from '@munaxa/ui';
import { Shell } from '@/components/shell';
import { useI18n } from '@/components/i18n-provider';
import { useConfirm } from '@/components/confirm';
import { SignInNotice } from '@/components/app-access';
import { humanStatus, initialsOf, shortDate } from '@/components/table-parts';
import { ROLE_AREAS, roleArea, roleLine, roleName, type RoleArea } from '@/lib/role-catalogue';
import { rolesApi, type RoleSummary } from '@/lib/roles';
import { usersApi, type SignInDelivery, type UserSummary } from '@/lib/users';
import { STATUS_TONE } from '../people-tab';
import { DetailsForm, arabicName, displayName } from '../user-forms';

/**
 * One person's page (like Work): their card and sign-in at the side, and every role as an on/off
 * switch grouped by area. Turning a role on gives it at once; turning one off asks first.
 */
export default function UserPage() {
  return (
    <Shell>
      <UserAccess />
    </Shell>
  );
}

function UserAccess() {
  const { userId } = useParams<{ userId: string }>();
  const toast = useToast();
  const { t, locale } = useI18n();
  const confirm = useConfirm();
  const [user, setUser] = useState<UserSummary | null>(null);
  const [roles, setRoles] = useState<RoleSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<SignInDelivery | null>(null);

  const load = useCallback(async () => {
    try {
      const [u, r] = await Promise.all([usersApi.list(), rolesApi.list()]);
      setUser(u.find((x) => x.id === userId) ?? null);
      setRoles(r);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to load users');
    } finally {
      setLoading(false);
    }
  }, [toast, userId]);

  useEffect(() => {
    void load();
  }, [load]);

  const groups = useMemo(() => {
    const order: (RoleArea | 'custom')[] = [...ROLE_AREAS, 'custom'];
    return order
      .map((area) => ({ area, list: roles.filter((r) => roleArea(r) === area) }))
      .filter((g) => g.list.length > 0);
  }, [roles]);

  if (loading) {
    return (
      <div className="flex justify-center py-16">
        <Spinner />
      </div>
    );
  }
  if (!user) {
    return <p className="text-sm text-muted-foreground">{t('access.notFound')}</p>;
  }
  const u = user;
  const held = new Set(u.roles.map((r) => r.id));
  const withoutEmail = u.email === null;
  const awaitingMunaxa = u.status === 'INVITED' && !u.munaxaLinked;
  const ar = arabicName(u);

  async function setRole(role: RoleSummary, on: boolean) {
    if (
      !on &&
      !(await confirm({
        title: t('access.takeAwayTitle'),
        description: t('access.takeAwayBody')
          .replace('{role}', roleName(role, locale))
          .replace('{name}', displayName(u)),
        confirmLabel: t('access.takeAway'),
      }))
    )
      return;
    setBusy(role.id);
    try {
      const next = on ? [...held, role.id] : [...held].filter((id) => id !== role.id);
      setUser(await usersApi.setRoles(u.id, next));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to save');
    } finally {
      setBusy(null);
    }
  }

  async function act(key: string, run: () => Promise<SignInDelivery | undefined>) {
    setBusy(key);
    try {
      const delivery = await run();
      if (delivery) setNotice(delivery);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed');
    } finally {
      setBusy(null);
    }
  }

  async function setStatus(status: 'ACTIVE' | 'SUSPENDED') {
    if (
      status === 'SUSPENDED' &&
      !(await confirm({
        title: t('access.suspendTitle'),
        description: t('access.suspendBody').replace('{name}', displayName(u)),
        confirmLabel: t('access.suspend'),
      }))
    )
      return;
    await act('status', async () => {
      setUser(await usersApi.update(u.id, { status }));
      return undefined;
    });
  }

  return (
    <div className="w-full space-y-4">
      <Link href="/settings/users" className="text-sm text-muted-foreground hover:text-foreground">
        <span aria-hidden className="inline-block rtl:-scale-x-100">
          ←
        </span>{' '}
        {t('access.back')}
      </Link>

      {notice ? (
        <SignInNotice email={u.email} delivery={notice} onDismiss={() => setNotice(null)} />
      ) : null}

      <div className="grid items-start gap-5 lg:grid-cols-[22rem_1fr]">
        <div className="space-y-4">
          <section className="school-panel space-y-3 p-6">
            {editing ? (
              <DetailsForm
                user={u}
                onSaved={(next) => {
                  setUser(next);
                  setEditing(false);
                }}
                onCancel={() => setEditing(false)}
              />
            ) : (
              <>
                <div className="flex flex-col items-center gap-2 text-center">
                  <span
                    aria-hidden
                    className="flex h-20 w-20 items-center justify-center rounded-full bg-primary/10 text-2xl font-semibold text-primary-800 dark:text-foreground"
                  >
                    {initialsOf(u.firstNameEn || u.email || '?', u.lastNameEn ?? '')}
                  </span>
                  <h1 className="font-display text-2xl font-semibold">{displayName(u)}</h1>
                  {ar ? (
                    <p className="text-sm text-muted-foreground" dir="rtl">
                      {ar}
                    </p>
                  ) : null}
                  <p className="text-sm text-muted-foreground" dir="ltr">
                    {u.email ?? t('users.noEmail')}
                  </p>
                  <Badge tone={STATUS_TONE[u.status]}>{humanStatus(u.status)}</Badge>
                </div>
                <dl className="divide-y divide-border text-sm">
                  <div className="flex justify-between gap-3 py-2">
                    <dt className="text-muted-foreground">{t('users.username')}</dt>
                    <dd>{u.username ?? '—'}</dd>
                  </div>
                  <div className="flex justify-between gap-3 py-2">
                    <dt className="text-muted-foreground">{t('common.phone')}</dt>
                    <dd dir="ltr">{u.phone ?? '—'}</dd>
                  </div>
                  <div className="flex justify-between gap-3 py-2">
                    <dt className="text-muted-foreground">{t('access.lastSignIn')}</dt>
                    <dd>{u.lastLoginAt ? shortDate(u.lastLoginAt, locale) : t('access.never')}</dd>
                  </div>
                </dl>
                <Button variant="outline" className="w-full" onClick={() => setEditing(true)}>
                  {t('access.changeDetails')}
                </Button>
              </>
            )}
          </section>

          <section className="school-panel space-y-3 p-5">
            <h2 className="text-lg font-semibold">{t('access.signIn')}</h2>
            <p className="text-sm text-muted-foreground">
              {withoutEmail
                ? t('access.signInNumber')
                : awaitingMunaxa
                  ? t('users.awaitingMunaxa')
                  : t('access.signInEmail')}
            </p>
            <div className="flex flex-wrap gap-2">
              {withoutEmail ? (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={busy !== null}
                  onClick={() =>
                    void act('code', async () =>
                      u.munaxaLinked
                        ? { setupCode: await usersApi.setupCode(u.id) }
                        : await usersApi.addWithoutEmailAgain(u.id),
                    )
                  }
                >
                  {u.munaxaLinked ? t('users.setupCode') : t('users.addAtMunaxa')}
                </Button>
              ) : awaitingMunaxa ? (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={busy !== null}
                  onClick={() => void act('invite', () => usersApi.resendInvitation(u.id))}
                >
                  {t('users.resendInvitation')}
                </Button>
              ) : (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={busy !== null}
                  onClick={() => void act('reset', () => usersApi.resetPassword(u.id))}
                >
                  {t('users.resetPassword')}
                </Button>
              )}
            </div>
            {u.status === 'SUSPENDED' || u.status === 'DISABLED' ? (
              <Button
                className="w-full"
                disabled={busy !== null}
                onClick={() => void setStatus('ACTIVE')}
              >
                {t('access.letBack')}
              </Button>
            ) : (
              <Button
                variant="outline"
                className="w-full text-destructive"
                disabled={busy !== null}
                onClick={() => void setStatus('SUSPENDED')}
              >
                {t('access.suspend')}
              </Button>
            )}
          </section>
        </div>

        <section className="school-panel space-y-5 p-5">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h2 className="text-xl font-semibold">{t('access.schoolRoles')}</h2>
              <p className="text-sm text-muted-foreground">{t('access.switchHint')}</p>
            </div>
            <span className="whitespace-nowrap text-sm text-muted-foreground">
              {t('access.hasOf')
                .replace('{count}', String(held.size))
                .replace('{total}', String(roles.length))}
            </span>
          </div>
          {groups.map(({ area, list }) => (
            <div key={area} className="space-y-1">
              <p className="border-b border-border pb-2 font-semibold text-muted-foreground">
                {t(`access.area.${area}`)}
              </p>
              {list.map((r) => {
                const on = held.has(r.id);
                const labelId = `role-${r.id}`;
                return (
                  <div
                    key={r.id}
                    className={
                      on
                        ? 'flex items-center justify-between gap-4 rounded-xl bg-primary/5 px-3 py-3'
                        : 'flex items-center justify-between gap-4 rounded-xl px-3 py-3'
                    }
                  >
                    <div className="min-w-0">
                      <p id={labelId} className="font-semibold">
                        {roleName(r, locale)}
                      </p>
                      <p className="text-sm text-muted-foreground">
                        {roleLine(r, locale) ?? t('access.madeBySchool')}
                      </p>
                    </div>
                    <Switch
                      checked={on}
                      disabled={busy !== null}
                      aria-labelledby={labelId}
                      onCheckedChange={(next) => void setRole(r, next)}
                    />
                  </div>
                );
              })}
            </div>
          ))}
        </section>
      </div>
    </div>
  );
}
