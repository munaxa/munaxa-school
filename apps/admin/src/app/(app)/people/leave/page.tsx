'use client';

import type { Route } from 'next';
import { Suspense, useCallback, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Shell, usePrincipal } from '@/components/shell';
import { useI18n } from '@/components/i18n-provider';
import { StatCard, StatLead } from '@/components/stat-board';
import { PersonCell, RowEnd, initialsOf, shortDate } from '@/components/table-parts';
import {
  Button,
  EmptyState,
  Spinner,
  TBody,
  TD,
  TH,
  THead,
  TR,
  Table,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  useToast,
} from '@munaxa/ui';
import { leaveApi, type LeaveRequest } from '@/lib/people';

/**
 * Staff leave (owner, 22 Dec 2026; regrouped 28 Dec 2026): the requests waiting for an answer as
 * the big card, who is on leave today and who starts this week, and two tabs, Waiting for you and
 * Coming up. Leave types moved to HR > HR settings.
 */
export default function LeaveManagementPage() {
  return (
    <Shell>
      <Suspense fallback={null}>
        <LeaveManagement />
      </Suspense>
    </Shell>
  );
}

/** YYYY-MM-DD of a date in the browser's own day. */
function isoDay(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function LeaveManagement() {
  const { t } = useI18n();
  const principal = usePrincipal();
  const router = useRouter();
  const params = useSearchParams();
  const canApprove = principal.permissions.includes('staff-leave:approve') || principal.isPlatform;
  const tab = !canApprove || params.get('tab') === 'coming' ? 'coming' : 'waiting';

  // Old links to the Leave types tab land on its new home.
  useEffect(() => {
    if (params.get('tab') === 'types') router.replace('/people/org?tab=leave-types');
  }, [params, router]);

  const [pending, setPending] = useState<LeaveRequest[]>([]);
  const [approved, setApproved] = useState<LeaveRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [waiting, ok] = await Promise.all([
        canApprove
          ? leaveApi.listRequests({ status: 'PENDING' }).catch(() => [] as LeaveRequest[])
          : Promise.resolve([] as LeaveRequest[]),
        leaveApi.listRequests({ status: 'APPROVED' }),
      ]);
      setPending(waiting);
      setApproved(ok);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load leave');
    } finally {
      setLoading(false);
    }
  }, [canApprove]);

  useEffect(() => {
    void load();
  }, [load]);

  function openTab(next: string) {
    router.replace(next === 'coming' ? '/people/leave?tab=coming' : '/people/leave', {
      scroll: false,
    });
  }

  const today = isoDay(new Date());
  const weekEnd = isoDay(new Date(Date.now() + 6 * 86_400_000));
  const day = (v: string) => v.slice(0, 10);
  const comingUp = approved
    .filter((r) => day(r.endDate) >= today)
    .sort((x, y) => x.startDate.localeCompare(y.startDate));
  const onLeaveToday = comingUp.filter((r) => day(r.startDate) <= today).length;
  const startingThisWeek = comingUp.filter(
    (r) => day(r.startDate) > today && day(r.startDate) <= weekEnd,
  ).length;

  return (
    <div className="w-full space-y-6">
      <header>
        <h1 className="font-display text-2xl font-semibold">{t('hr.leaveManagement')}</h1>
        <p className="text-muted-foreground text-sm">{t('leavePage.subtitle')}</p>
      </header>
      {error ? (
        <p className="text-destructive text-sm" role="alert">
          {error}
        </p>
      ) : null}

      {loading ? (
        <div className="flex justify-center py-16">
          <Spinner />
        </div>
      ) : (
        <>
          <section className="grid gap-4 lg:grid-cols-[1fr_1.6fr]">
            {canApprove ? (
              <StatLead
                value={pending.length}
                label={t('leavePage.waitingLead')}
                hint={t('leavePage.waitingHint')}
              />
            ) : (
              <StatLead
                value={onLeaveToday}
                label={t('leavePage.onLeaveToday')}
                hint={t('leavePage.onLeaveTodayHint')}
              />
            )}
            <div className="grid gap-4">
              {canApprove ? (
                <StatCard
                  label={t('leavePage.onLeaveToday')}
                  hint={t('leavePage.onLeaveTodayHint')}
                  value={onLeaveToday}
                />
              ) : null}
              <StatCard
                label={t('leavePage.startingThisWeek')}
                hint={t('leavePage.startingThisWeekHint')}
                value={startingThisWeek}
              />
            </div>
          </section>

          <Tabs value={tab} onValueChange={openTab} className="school-tabs">
            <TabsList>
              {canApprove ? (
                <TabsTrigger value="waiting">{t('leavePage.tabWaiting')}</TabsTrigger>
              ) : null}
              <TabsTrigger value="coming">{t('leavePage.tabComing')}</TabsTrigger>
            </TabsList>
            {canApprove ? (
              <TabsContent value="waiting" className="school-tabpanel">
                <ApprovalQueue pending={pending} onChanged={load} />
              </TabsContent>
            ) : null}
            <TabsContent value="coming" className="school-tabpanel">
              <ComingUp requests={comingUp} today={today} />
            </TabsContent>
          </Tabs>
        </>
      )}
    </div>
  );
}

/** Approved leave that is on now or still to come, soonest first. */
function ComingUp({ requests, today }: { requests: LeaveRequest[]; today: string }) {
  const { t, locale } = useI18n();
  if (requests.length === 0) return <EmptyState title={t('leavePage.noComing')} />;
  return (
    <div className="school-panel p-3">
      <Table>
        <THead>
          <TR>
            <TH>{t('leavePage.employee')}</TH>
            <TH>{t('leavePage.leaveType')}</TH>
            <TH>{t('leavePage.from')}</TH>
            <TH>{t('leavePage.to')}</TH>
            <TH>{t('leavePage.daysColumn')}</TH>
          </TR>
        </THead>
        <TBody>
          {requests.map((r) => (
            <TR key={r.id}>
              <TD>
                <PersonCell
                  initials={initialsOf(r.employee.firstNameEn, r.employee.lastNameEn)}
                  name={`${r.employee.firstNameEn} ${r.employee.lastNameEn}`}
                  sub={r.startDate.slice(0, 10) <= today ? t('leavePage.onLeaveNow') : undefined}
                  href={`/people/employees/${r.employee.id}` as Route}
                />
              </TD>
              <TD>{r.leaveType.name}</TD>
              <TD className="whitespace-nowrap">{shortDate(r.startDate, locale)}</TD>
              <TD className="whitespace-nowrap">{shortDate(r.endDate, locale)}</TD>
              <TD>{Number(r.workingDays)}</TD>
            </TR>
          ))}
        </TBody>
      </Table>
    </div>
  );
}

function ApprovalQueue({
  pending,
  onChanged,
}: {
  pending: LeaveRequest[];
  onChanged: () => Promise<void>;
}) {
  const { t, locale } = useI18n();
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);

  async function decide(id: string, action: 'approve' | 'reject') {
    setBusy(id);
    try {
      if (action === 'approve') await leaveApi.approve(id);
      else await leaveApi.reject(id);
      await onChanged();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed');
    } finally {
      setBusy(null);
    }
  }

  if (pending.length === 0) return <EmptyState title={t('hr.noPendingLeave')} />;

  return (
    <div className="school-panel p-3">
      <Table>
        <THead>
          <TR>
            <TH>{t('leavePage.employee')}</TH>
            <TH>{t('leavePage.leaveType')}</TH>
            <TH>{t('leavePage.from')}</TH>
            <TH>{t('leavePage.to')}</TH>
            <TH>{t('leavePage.daysColumn')}</TH>
            <TH className="w-52" aria-label={t('common.actions')} />
          </TR>
        </THead>
        <TBody>
          {pending.map((r) => (
            <TR key={r.id}>
              <TD>
                <PersonCell
                  initials={initialsOf(r.employee.firstNameEn, r.employee.lastNameEn)}
                  name={`${r.employee.firstNameEn} ${r.employee.lastNameEn}`}
                  sub={r.reason ?? undefined}
                  href={`/people/employees/${r.employee.id}` as Route}
                />
              </TD>
              <TD>
                {r.leaveType.name}
                {r.requiredLevels > 1 ? (
                  <span className="text-muted-foreground block text-xs">
                    {t('leavePage.step')
                      .replace('{n}', String(r.currentLevel))
                      .replace('{of}', String(r.requiredLevels))}
                  </span>
                ) : null}
              </TD>
              <TD className="whitespace-nowrap">{shortDate(r.startDate, locale)}</TD>
              <TD className="whitespace-nowrap">{shortDate(r.endDate, locale)}</TD>
              <TD>{Number(r.workingDays)}</TD>
              <TD>
                <RowEnd>
                  <Button
                    size="sm"
                    disabled={busy === r.id}
                    onClick={() => void decide(r.id, 'approve')}
                  >
                    {t('hr.approve')}
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy === r.id}
                    onClick={() => void decide(r.id, 'reject')}
                  >
                    {t('hr.reject')}
                  </Button>
                </RowEnd>
              </TD>
            </TR>
          ))}
        </TBody>
      </Table>
    </div>
  );
}
