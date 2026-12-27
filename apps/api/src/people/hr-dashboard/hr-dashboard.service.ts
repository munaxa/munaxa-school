import { Injectable } from '@nestjs/common';
import { modulePlanFeature } from '@school/domain';
import { FeatureGate } from '../../feature-flags/feature-gate.service';
import { FeatureFlagKey } from '../../feature-flags/require-feature.decorator';
import { TenantContextStore } from '../../prisma/tenant-context';
import { SubscriptionService } from '../../subscription/subscription.service';
import { HrDashboardRepository, type ExpiringItem } from './hr-dashboard.repository';
import type { ReportTable } from '../../reporting/export/report.types';

/** Days ahead within which an expiring item is surfaced on the dashboard summary. */
const DASHBOARD_WINDOW_DAYS = 60;

export interface HrAlert extends ExpiringItem {
  severity: 'overdue' | 'due_soon';
  daysRemaining: number;
}

@Injectable()
export class HrDashboardService {
  constructor(
    private readonly repo: HrDashboardRepository,
    private readonly gate: FeatureGate,
    private readonly subscriptions: SubscriptionService,
  ) {}

  /**
   * Whether an optional module (recruitment, performance, training) works for the current school:
   * in the plan and switched on. While it does not, the dashboard and alerts say nothing about it,
   * as if it did not exist. Fails closed without a school.
   */
  private async moduleOn(key: string): Promise<boolean> {
    const tenantId = TenantContextStore.getTenantId();
    if (!tenantId) return false;
    const feature = modulePlanFeature(key);
    if (feature && !(await this.subscriptions.canUseFeature(tenantId, feature))) return false;
    return this.gate.isEnabled(tenantId, key);
  }

  /** The expiring items, without training records while the training module is off. */
  private async visibleExpiring(cutoff: Date): Promise<ExpiringItem[]> {
    const [items, trainingOn] = await Promise.all([
      this.repo.expiringItems(cutoff),
      this.moduleOn(FeatureFlagKey.TRAINING),
    ]);
    return trainingOn ? items : items.filter((i) => i.type !== 'training');
  }

  async dashboard() {
    const cutoff = this.cutoff(DASHBOARD_WINDOW_DAYS);
    const [byStatus, byDepartment, counts, expiring, recruitmentOn, performanceOn] =
      await Promise.all([
        this.repo.headcountByStatus(),
        this.repo.headcountByDepartment(),
        this.repo.counts(),
        this.visibleExpiring(cutoff),
        this.moduleOn(FeatureFlagKey.RECRUITMENT),
        this.moduleOn(FeatureFlagKey.PERFORMANCE),
      ]);
    const total = byStatus.reduce((sum, s) => sum + s.count, 0);
    const expiringByType = expiring.reduce<Record<string, number>>((acc, item) => {
      acc[item.type] = (acc[item.type] ?? 0) + 1;
      return acc;
    }, {});

    return {
      generatedAt: new Date().toISOString(),
      windowDays: DASHBOARD_WINDOW_DAYS,
      headcount: { total, byStatus, byDepartment: byDepartment.slice(0, 10) },
      leave: { pendingApprovals: counts.pendingLeave },
      // Zero while the optional module is off (the admin website hides these numbers then).
      recruitment: recruitmentOn
        ? { openPostings: counts.openPostings, activeApplicants: counts.activeApplicants }
        : { openPostings: 0, activeApplicants: 0 },
      assets: {
        total: counts.assetsTotal,
        assigned: counts.assetsAssigned,
        available: counts.assetsAvailable,
      },
      performance: performanceOn
        ? { activeCycles: counts.activeCycles, reviewsAwaitingAck: counts.reviewsAwaitingAck }
        : { activeCycles: 0, reviewsAwaitingAck: 0 },
      expiring: {
        documents: expiringByType.document ?? 0,
        contracts: expiringByType.contract ?? 0,
        certificates: expiringByType.certificate ?? 0,
        training: expiringByType.training ?? 0,
        probation: expiringByType.probation ?? 0,
      },
    };
  }

  /**
   * The actionable HR alerts feed (also the automation/notification source of truth: a scheduled job
   * would consume this same query to dispatch reminders). `within` bounds the look-ahead window.
   */
  async alerts(within: number): Promise<HrAlert[]> {
    const items = await this.visibleExpiring(this.cutoff(within));
    const today = this.startOfToday();
    return items.map((item) => {
      const due = new Date(`${item.dueDate}T00:00:00.000Z`);
      const daysRemaining = Math.round((due.getTime() - today.getTime()) / 86_400_000);
      return {
        ...item,
        daysRemaining,
        severity: daysRemaining < 0 ? 'overdue' : 'due_soon',
      };
    });
  }

  /** Employee headcount roster as a generic {@link ReportTable} for csv/xlsx/pdf export. */
  async rosterReport(): Promise<ReportTable> {
    const rows = await this.repo.roster();
    return {
      title: 'Employee headcount roster',
      subtitle: `${rows.length} employees`,
      columns: [
        { key: 'employeeNumber', header: 'Employee #' },
        { key: 'name', header: 'Name' },
        { key: 'jobTitle', header: 'Job title' },
        { key: 'department', header: 'Department' },
        { key: 'status', header: 'Status' },
        { key: 'hireDate', header: 'Hire date' },
      ],
      rows: rows.map((r) => ({
        employeeNumber: r.employeeNumber ?? '',
        name: `${r.firstNameEn} ${r.lastNameEn}`,
        jobTitle: r.jobTitle,
        department: r.department?.name ?? '',
        status: r.status,
        hireDate: r.hireDate ? r.hireDate.toISOString().slice(0, 10) : '',
      })),
      generatedAt: new Date().toISOString(),
    };
  }

  private cutoff(days: number): Date {
    const d = this.startOfToday();
    d.setUTCDate(d.getUTCDate() + days);
    return d;
  }
  private startOfToday(): Date {
    const now = new Date();
    return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  }
}
