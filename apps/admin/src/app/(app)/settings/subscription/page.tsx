'use client';

import { useCallback, useEffect, useState } from 'react';
import { PLAN_FEATURE_LABELS } from '@school/domain';
import { humanizeKey } from '@/lib/auth';
import { Shell, usePrincipal } from '@/components/shell';
import { Badge, Button, Progress, Select, Spinner, Textarea, cn, useToast } from '@munaxa/ui';
import { PageTitle } from '@/components/side-form';
import { StatCard, StatLead } from '@/components/stat-board';
import {
  subscriptionApi,
  formatLimit,
  formatPrice,
  type PlanView,
  type SubscriptionSummary,
  type UpgradeRequest,
} from '@/lib/subscription';
import { humanStatus, shortDate } from '@/lib/table-format';

const LIMIT_LABEL: Record<string, string> = {
  students: 'Students',
  campuses: 'Campuses',
  staff: 'Staff',
  storage_gb: 'Storage (GB)',
};

const STATUS_TONE: Record<string, 'default' | 'success' | 'warning' | 'danger' | 'muted'> = {
  ACTIVE: 'success',
  TRIALING: 'default',
  GRACE_PERIOD: 'warning',
  PAST_DUE: 'warning',
  SUSPENDED: 'danger',
  CANCELLED: 'muted',
  EXPIRED: 'danger',
  NONE: 'muted',
};

export default function SubscriptionSettingsPage() {
  const toast = useToast();
  const principal = usePrincipal();
  const canRequest = principal.permissions.includes('subscription:upgrade-request');
  const [summary, setSummary] = useState<SubscriptionSummary | null>(null);
  const [plans, setPlans] = useState<PlanView[]>([]);
  const [requests, setRequests] = useState<UpgradeRequest[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      const [s, p, r] = await Promise.all([
        subscriptionApi.summary(),
        subscriptionApi.plans(),
        subscriptionApi.upgradeRequests(),
      ]);
      setSummary(s);
      setPlans(p);
      setRequests(r);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to load subscription');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading) {
    return (
      <Shell>
        <div className="flex items-center gap-2 p-6 text-muted-foreground">
          <Spinner /> Loading…
        </div>
      </Shell>
    );
  }
  if (!summary) return null;

  const currentTier = summary.plan?.tier;
  const upgradeOptions = plans.filter((p) => p.id !== summary.plan?.id);
  const pending = requests.find((r) => r.status === 'PENDING');

  const endsAt = summary.trialEndsAt ?? summary.currentPeriodEnd;

  return (
    <Shell>
      <div className="w-full space-y-6">
        <PageTitle
          title="Subscription"
          subtitle="Your current plan, usage and renewal. To change plan, request an upgrade: our team reviews and applies it with no downtime."
        />

        <section className="grid gap-4 lg:grid-cols-[1fr_1.6fr]">
          <StatLead
            value={summary.daysRemaining ?? '—'}
            label={summary.isTrial ? 'Days left in your trial' : 'Days until renewal'}
            hint={
              <>
                {summary.plan?.name ?? 'No plan assigned'} · {humanStatus(summary.status)}
              </>
            }
          />
          <div className="grid gap-4">
            <StatCard
              label="Billing"
              value={summary.billingCycle ? humanStatus(summary.billingCycle) : '—'}
            />
            <StatCard
              label={summary.isTrial ? 'Trial ends' : 'Renews'}
              value={endsAt ? shortDate(endsAt) : '—'}
            />
          </div>
        </section>

        <section className="school-panel space-y-4 p-6">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-lg font-semibold">
              {summary.plan?.name ?? 'No plan assigned'}{' '}
              {summary.isTrial ? <Badge tone="default">Trial</Badge> : null}
            </h2>
            <Badge tone={STATUS_TONE[summary.status] ?? 'muted'}>
              {humanStatus(summary.status)}
            </Badge>
          </div>
          {/* Usage vs limits */}
          <div className="space-y-3">
            {summary.usage.map((u) => {
              const pct =
                u.limit && u.limit > 0 ? Math.min(100, Math.round((u.used / u.limit) * 100)) : 0;
              return (
                <div key={u.key}>
                  <div className="mb-1 flex justify-between text-sm">
                    <span className="font-medium">{LIMIT_LABEL[u.key] ?? u.key}</span>
                    <span className={u.exceeded ? 'text-destructive' : 'text-muted-foreground'}>
                      {u.used.toLocaleString('en-GB')} / {formatLimit(u.limit)}
                    </span>
                  </div>
                  {u.limit !== null ? <Progress value={pct} /> : null}
                  {u.exceeded ? (
                    <p className="text-destructive mt-1 text-xs">
                      You have reached the {summary.plan?.name} plan {LIMIT_LABEL[u.key] ?? u.key}{' '}
                      limit ({u.limit}). Upgrade to add more.
                    </p>
                  ) : null}
                </div>
              );
            })}
          </div>
        </section>

        {/* Upgrade */}
        {pending ? (
          <div className="school-panel flex items-center justify-between p-5">
            <span className="text-sm">
              Upgrade to <strong>{pending.requestedPlan?.name}</strong> is waiting for our review.
            </span>
            <Badge tone="warning">Waiting</Badge>
          </div>
        ) : canRequest && upgradeOptions.length > 0 ? (
          <UpgradeForm options={upgradeOptions} currentTier={currentTier} onRequested={load} />
        ) : null}

        {/* Plan comparison */}
        <div className="grid gap-4 md:grid-cols-3">
          {plans.map((p) => (
            <div
              key={p.id}
              className={cn(
                'school-panel space-y-2 p-5 text-sm',
                p.id === summary.plan?.id && 'ring-primary-strong ring-2',
              )}
            >
              <h3 className="flex items-center justify-between text-base font-semibold">
                {p.name}
                {p.id === summary.plan?.id ? <Badge tone="success">Current</Badge> : null}
              </h3>
              <div className="space-y-2">
                <p className="font-display text-lg font-semibold">
                  {formatPrice(p.priceMonthly, p.currency)}
                  {p.priceMonthly !== null ? (
                    <span className="text-xs font-normal text-muted-foreground"> /mo</span>
                  ) : null}
                </p>
                <ul className="space-y-1 text-muted-foreground">
                  <li>Students: {formatLimit(p.limits.maxStudents)}</li>
                  <li>Campuses: {formatLimit(p.limits.maxCampuses)}</li>
                  <li>Staff: {formatLimit(p.limits.maxStaff)}</li>
                  <li>Storage: {formatLimit(p.limits.storageGb)} GB</li>
                </ul>
                {p.features.length ? (
                  <div className="flex flex-wrap gap-1 pt-1">
                    {/* Walkthrough M-14: the feature's name, never its key. */}
                    {p.features.map((f) => (
                      <Badge key={f} tone="muted">
                        {(PLAN_FEATURE_LABELS as Record<string, string | undefined>)[f] ??
                          humanizeKey(f)}
                      </Badge>
                    ))}
                  </div>
                ) : null}
              </div>
            </div>
          ))}
        </div>
      </div>
    </Shell>
  );
}

function UpgradeForm({
  options,
  currentTier,
  onRequested,
}: {
  options: PlanView[];
  currentTier: string | undefined;
  onRequested: () => Promise<void>;
}) {
  const toast = useToast();
  const [planId, setPlanId] = useState(options[0]?.id ?? '');
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);

  async function submit() {
    if (!planId) return;
    setSubmitting(true);
    try {
      await subscriptionApi.requestUpgrade({ requestedPlanId: planId, ...(note ? { note } : {}) });
      toast.success('Upgrade requested — our team will review it shortly');
      setNote('');
      await onRequested();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to submit request');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section className="school-panel space-y-3 p-6">
      <h2 className="text-lg font-semibold">Request an upgrade</h2>
      <div className="space-y-3">
        {currentTier ? (
          <p className="text-sm text-muted-foreground">
            You are on <strong>{humanStatus(currentTier)}</strong>. Choose a plan to request.
          </p>
        ) : null}
        <Select value={planId} onChange={(e) => setPlanId(e.target.value)}>
          {options.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </Select>
        <Textarea
          placeholder="Anything we should know? (optional)"
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
        <Button onClick={() => void submit()} disabled={submitting}>
          {submitting ? 'Submitting…' : 'Request upgrade'}
        </Button>
      </div>
    </section>
  );
}
