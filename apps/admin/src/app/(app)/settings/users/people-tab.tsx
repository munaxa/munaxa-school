'use client';

import { useMemo, useState } from 'react';
import type { Route } from 'next';
import { Badge, Table, TBody, TD, TH, THead, TR, cn } from '@munaxa/ui';
import { useI18n } from '@/components/i18n-provider';
import { StatCard, StatLead, leadButtonClass } from '@/components/stat-board';
import { OpenLink, PersonCell, humanStatus, initialsOf, shortDate } from '@/components/table-parts';
import { roleName } from '@/lib/role-catalogue';
import type { SignInDelivery, UserStatus, UserSummary } from '@/lib/users';
import type { RoleSummary } from '@/lib/roles';
import { CreateUser, displayName } from './user-forms';

export const STATUS_TONE: Record<UserStatus, 'success' | 'warning' | 'danger' | 'muted'> = {
  ACTIVE: 'success',
  INVITED: 'muted',
  SUSPENDED: 'warning',
  DISABLED: 'danger',
};

const FILTERS = ['all', 'active', 'invited', 'suspended', 'admins'] as const;
type Filter = (typeof FILTERS)[number];

const isAdmin = (u: UserSummary) => u.roles.some((r) => r.key === 'SchoolAdmin');

function matches(filter: Filter, u: UserSummary): boolean {
  if (filter === 'active') return u.status === 'ACTIVE';
  if (filter === 'invited') return u.status === 'INVITED';
  if (filter === 'suspended') return u.status === 'SUSPENDED' || u.status === 'DISABLED';
  if (filter === 'admins') return isAdmin(u);
  return true;
}

/** People with access: the figures, quick filters and one table, with New user at the side. */
export function PeopleTab({
  users,
  roles,
  creating,
  onCancelCreate,
  onCreated,
}: {
  users: UserSummary[];
  roles: RoleSummary[];
  creating: boolean;
  onCancelCreate: () => void;
  onCreated: (user: UserSummary, delivery: SignInDelivery) => void;
}) {
  const { t, locale } = useI18n();
  const [filter, setFilter] = useState<Filter>('all');
  const byId = useMemo(() => new Map(roles.map((r) => [r.id, r])), [roles]);
  const count = (f: Filter) => users.filter((u) => matches(f, u)).length;
  const invited = count('invited');
  const signedIn = users.filter((u) => u.lastLoginAt).length;
  const shown = users.filter((u) => matches(filter, u));

  const table = (
    <Table>
      <THead>
        <TR>
          <TH>{t('access.person')}</TH>
          <TH>{t('access.roles')}</TH>
          <TH>{t('common.status')}</TH>
          <TH className="whitespace-nowrap">{t('access.lastSignIn')}</TH>
          <TH />
        </TR>
      </THead>
      <TBody>
        {shown.length === 0 ? (
          <TR>
            <TD colSpan={5} className="py-8 text-center text-muted-foreground">
              {t('users.noUsers')}
            </TD>
          </TR>
        ) : (
          shown.map((u) => {
            const href = `/settings/users/${u.id}` as Route;
            return (
              <TR key={u.id}>
                <TD>
                  <PersonCell
                    initials={initialsOf(u.firstNameEn || u.email || '?', u.lastNameEn ?? '')}
                    name={displayName(u)}
                    sub={u.email ?? t('users.noEmail')}
                    subDir="ltr"
                    href={href}
                  />
                </TD>
                <TD>
                  <span className="flex flex-wrap gap-1">
                    {u.roles.map((r) => (
                      <span
                        key={r.id}
                        className="whitespace-nowrap rounded-full bg-primary/10 px-2.5 py-0.5 text-xs font-medium text-primary-800 dark:text-foreground"
                      >
                        {roleName(
                          byId.get(r.id) ?? { key: r.key, nameEn: r.nameEn, nameAr: null },
                          locale,
                        )}
                      </span>
                    ))}
                  </span>
                </TD>
                <TD>
                  <Badge tone={STATUS_TONE[u.status]}>{humanStatus(u.status)}</Badge>
                </TD>
                <TD className="whitespace-nowrap">
                  {u.lastLoginAt ? shortDate(u.lastLoginAt, locale) : t('access.never')}
                </TD>
                <TD className="text-end">
                  <OpenLink label={t('table.open')} href={href} />
                </TD>
              </TR>
            );
          })
        )}
      </TBody>
    </Table>
  );

  return (
    <div className="space-y-5">
      <section className="grid items-stretch gap-4 lg:grid-cols-[1fr_2fr]">
        <StatLead
          className="min-h-0"
          value={String(users.length)}
          label={t('access.canSignIn')}
          hint={t('access.canSignInHint')
            .replace('{signed}', String(signedIn))
            .replace('{invited}', String(invited))}
        >
          <button type="button" className={leadButtonClass} onClick={() => setFilter('invited')}>
            {t('access.seeInvitations')}
            <span aria-hidden className="inline-block rtl:-scale-x-100">
              →
            </span>
          </button>
        </StatLead>
        <div className="grid gap-3 sm:grid-cols-2">
          <StatCard label={t('access.invitationsWaiting')} value={String(invited)} />
          <StatCard label={t('access.schoolAdmins')} value={String(count('admins'))} />
          <StatCard label={t('access.suspended')} value={String(count('suspended'))} />
          <StatCard label={t('access.neverSignedIn')} value={String(users.length - signedIn)} />
        </div>
      </section>

      <div className="flex flex-wrap items-center gap-2" role="group" aria-label={t('access.show')}>
        {FILTERS.map((f) => (
          <button
            key={f}
            type="button"
            aria-pressed={filter === f}
            onClick={() => setFilter(f)}
            className={cn(
              'whitespace-nowrap rounded-full border px-3 py-1 text-sm font-medium',
              filter === f
                ? 'border-primary-800 bg-primary-800 text-white'
                : 'border-border bg-card hover:bg-secondary/50',
            )}
          >
            {t(`access.filter.${f}`)} {count(f)}
          </button>
        ))}
      </div>

      {creating ? (
        <div className="grid items-start gap-5 lg:grid-cols-[1fr_24rem]">
          <div className="min-w-0">{table}</div>
          <CreateUser roles={roles} onCancel={onCancelCreate} onCreated={onCreated} />
        </div>
      ) : (
        table
      )}
    </div>
  );
}
