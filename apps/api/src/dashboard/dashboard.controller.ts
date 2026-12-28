import { Body, Controller, Get, Headers, Ip, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Permission } from '@school/domain';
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

/** Tenant-wide KPI overview for the admin landing dashboard. */
@ApiTags('dashboard')
@ApiBearerAuth()
@Controller({ path: 'dashboard', version: '1' })
export class DashboardController {
  constructor(
    private readonly repo: DashboardRepository,
    private readonly todayRepo: TodayRepository,
    private readonly teacherScope: TeacherScopeService,
  ) {}

  /** The permissions that open a line on the Today desk; anyone holding none of them gets 403. */
  private static readonly TODAY_PERMISSIONS = [
    Permission.ATTENDANCE_READ,
    Permission.STAFF_LEAVE_APPROVE,
    Permission.FINANCE_APPROVE,
    Permission.FINANCE_READ,
    Permission.EMPLOYEE_READ,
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
    const access: TodayAccess = {
      // School-wide attendance only for callers whose attendance is not limited to their own
      // classes (a teacher's or a family's): they see their classes on their own pages.
      attendance:
        has(Permission.ATTENDANCE_READ) &&
        (user.isPlatform || (await this.teacherScope.allowedSectionIds()) === null),
      staffLeave: has(Permission.STAFF_LEAVE_APPROVE),
      feeApprovals: has(Permission.FINANCE_APPROVE),
      finance: has(Permission.FINANCE_READ),
      staffDocuments: has(Permission.EMPLOYEE_READ),
      staffCorrections: has(Permission.ATTENDANCE_CORRECTION_APPROVE),
      transport: has(Permission.BUS_READ),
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
