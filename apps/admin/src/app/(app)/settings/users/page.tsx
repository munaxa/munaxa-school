'use client';

import { Suspense, useCallback, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Button, Spinner, Tabs, TabsContent, TabsList, TabsTrigger, useToast } from '@munaxa/ui';
import { Shell } from '@/components/shell';
import { useI18n } from '@/components/i18n-provider';
import { SignInNotice } from '@/components/app-access';
import { usersApi, type SignInDelivery, type UserSummary } from '@/lib/users';
import { rolesApi, type PermissionCatalogEntry, type RoleSummary } from '@/lib/roles';
import { PeopleTab } from './people-tab';
import { RolesTab } from './roles-tab';

/**
 * Settings > Users and roles (owner, 22 Dec 2026: "make users and roles as Munaxa Work"): one page
 * with two folder tabs. People with access: everyone who can sign in and the roles each holds.
 * Roles: the ready-made roles, what each allows and who has it. A person opens on their own page
 * with every role as an on/off switch. /settings/roles now opens the Roles tab here.
 */
export default function UsersAndRolesPage() {
  return (
    <Shell>
      <Suspense fallback={null}>
        <UsersAndRoles />
      </Suspense>
    </Shell>
  );
}

function UsersAndRoles() {
  const toast = useToast();
  const { t } = useI18n();
  const router = useRouter();
  const params = useSearchParams();
  const tab = params.get('tab') === 'roles' ? 'roles' : 'people';
  const [users, setUsers] = useState<UserSummary[]>([]);
  const [roles, setRoles] = useState<RoleSummary[]>([]);
  const [catalog, setCatalog] = useState<PermissionCatalogEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [notice, setNotice] = useState<{ email: string | null; delivery: SignInDelivery } | null>(
    null,
  );

  const load = useCallback(async () => {
    try {
      const [u, r, c] = await Promise.all([
        usersApi.list(),
        rolesApi.list(),
        rolesApi.catalog().catch(() => [] as PermissionCatalogEntry[]),
      ]);
      setUsers(u);
      setRoles(r);
      setCatalog(c);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to load users');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    void load();
  }, [load]);

  function upsertUser(u: UserSummary) {
    setUsers((prev) => {
      const i = prev.findIndex((x) => x.id === u.id);
      if (i === -1) return [u, ...prev];
      const next = [...prev];
      next[i] = u;
      return next;
    });
  }

  function openTab(next: string) {
    router.replace(next === 'roles' ? '/settings/users?tab=roles' : '/settings/users', {
      scroll: false,
    });
  }

  return (
    <div className="w-full space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold">{t('access.title')}</h1>
          <p className="text-sm text-muted-foreground">{t('access.subtitle')}</p>
        </div>
        <Button
          onClick={() => {
            openTab('people');
            setCreating(true);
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

      {loading ? (
        <div className="flex justify-center py-16">
          <Spinner />
        </div>
      ) : (
        <Tabs value={tab} onValueChange={openTab} className="school-tabs">
          <TabsList>
            <TabsTrigger value="people">{t('access.tabPeople')}</TabsTrigger>
            <TabsTrigger value="roles">{t('access.tabRoles')}</TabsTrigger>
          </TabsList>
          <TabsContent value="people" className="school-tabpanel">
            <PeopleTab
              users={users}
              roles={roles}
              creating={creating}
              onCancelCreate={() => setCreating(false)}
              onCreated={(u, delivery) => {
                upsertUser(u);
                setCreating(false);
                setNotice({ email: u.email, delivery });
              }}
            />
          </TabsContent>
          <TabsContent value="roles" className="school-tabpanel">
            <RolesTab
              users={users}
              roles={roles}
              catalog={catalog}
              onRolesChange={setRoles}
              onUserSaved={upsertUser}
            />
          </TabsContent>
        </Tabs>
      )}
    </div>
  );
}
