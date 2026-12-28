import { Body, Controller, Get, Headers, Ip, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Permission, modulePlanFeature } from '@school/domain';
import {
  RequireAnyPermission,
  RequirePermissions,
} from '../auth/decorators/require-permissions.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../auth/auth.types';
import { DashboardRepository } from './dashboard.repository';
import { RevealDto } from './dashboard.dto';
import { TodayRepository, type TodayAccess } from './today.repository';
import { TeacherScopeService } from '../teacher-portal/scope/teacher-scope.service';
import { FeatureGate } from '../feature-flags/feature-gate.service';
import { FeatureFlagKey } from '../feature-flags/require-feature.decorator';
import { SubscriptionService } from '../subscription/subscription.service';
import { TenantContextStore } from '../prisma/tenant-context';

/** Tenant-wide KPI overview for the admin landing dashboard. */
@ApiTags('dashboard')
@ApiBearerAuth()
@Controller({ path: 'dashboard', version: '1' })
export class DashboardController {
  constructor(
    private readonly repo: DashboardRepository,
    private readonly todayRepo: TodayRepository,
    private readonly teacherScope: TeacherScopeService,
    private readonly gate: FeatureGate,
    private readonly subscriptions: SubscriptionService,
  ) {}

  /** Bus tracking works for this school only when it is in the plan and switched on. */
  private async busTrackingOn(): Promise<boolean> {
    const tenantId = TenantContextStore.getTenantId();
    if (!tenantId) return false;
    const feature = modulePlanFeature(FeatureFlagKey.BUS_TRACKING);
    if (feature && !(await this.subscriptions.canUseFeature(tenantId, feature))) return false;
    return this.gate.isEnabled(tenantId, FeatureFlagKey.BUS_TRACKING);
  }

  /** The permissions that open a line on the Today desk; anyone holding none of them gets 403. */
  private static readonly TODAY_PERMISSIONS = [
    Permission.ATTENDANCE_READ,
    Permission.STAFF_LEAVE_APPROVE,
    Permission.FINANCE_APPROVE,
    Permission.FINANCE_READ,
    Permission.HR_DOCUMENT_READ,
    Permission.ATTENDANCE_CORRECTION_APPROVE,
    Permission.BUS_READ,
  ];

  @Get('today')
  @RequireAnyPermission(...DashboardController.TODAY_PERMISSIONS)
  @ApiOperation({
    summary: 'Today desk: what needs the caller today, each line gated by its own permission',
  })
  async today(@CurrentUser() user: AuthenticatedUser) {
    const has = (p: Permission) => user.isPlatform || user.permissions.includes(p);
    // School-wide figures only for callers whose reach is not limited to their own classes or
    // children (teachers and families): they see theirs on their own pages. Parents hold
    // finance:read and attendance:read for their children, never for the whole school.
    const schoolWide = user.isPlatform || (await this.teacherScope.allowedSectionIds()) === null;
    const access: TodayAccess = {
      attendance: schoolWide && has(Permission.ATTENDANCE_READ),
      staffLeave: has(Permission.STAFF_LEAVE_APPROVE),
      feeApprovals: has(Permission.FINANCE_APPROVE),
      finance: schoolWide && has(Permission.FINANCE_READ),
      // The same permission the staff documents themselves need.
      staffDocuments: has(Permission.HR_DOCUMENT_READ),
      staffCorrections: has(Permission.ATTENDANCE_CORRECTION_APPROVE),
      transport: has(Permission.BUS_READ) && (await this.busTrackingOn()),
    };
    return this.todayRepo.today(access);
  }

  @Get('overview')
  @RequirePermissions(Permission.REPORT_READ)
  @ApiOperation({
    summary: 'Students, staff, today attendance, finance, e-invoice, recent activity',
  })
  overview(@CurrentUser() user: AuthenticatedUser) {
    // Financial figures are only computed into the payload for callers holding finance:read.
    const includeFinance = user.isPlatform || user.permissions.includes(Permission.FINANCE_READ);
    // The audit feed names other staff and their sign-ins: only for those who may read the audit log.
    const includeActivity = user.isPlatform || user.permissions.includes(Permission.AUDIT_READ);
    return this.repo.overview(includeFinance, includeActivity);
  }

  @Post('reveal')
  @RequirePermissions(Permission.FINANCE_READ)
  @ApiOperation({ summary: 'Audit a reveal of masked financial figures (who/what/when)' })
  async reveal(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: RevealDto,
    @Ip() ip: string,
    @Headers('user-agent') userAgent?: string,
  ) {
    await this.repo.recordReveal({
      actorUserId: user.userId,
      actorRole: user.roles[0] ?? null,
      scope: dto.scope,
      ip,
      userAgent: userAgent ?? null,
    });
    return { ok: true };
  }
}
