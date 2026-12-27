import { BadRequestException, Injectable } from '@nestjs/common';
import {
  LeaveApprovalDecision,
  StaffLeaveStatus,
  type Prisma,
  type StaffLeaveBalance,
  type StaffLeaveType,
} from '@prisma/client';
import { TenantRepository } from '../../common/tenant.repository';
import { TenantContextStore } from '../../prisma/tenant-context';
import type { TxClient } from '../../prisma/tenant.helpers';
import {
  fitsInBalance,
  notEnoughDaysMessage,
  remainingLeaveDays,
  type LeaveTypeLimitInput,
} from './leave-balance.logic';

/** The leave-type facts the balance rule needs. */
export interface LeaveTypeLimit extends LeaveTypeLimitInput {
  id: string;
}

const REQUEST_INCLUDE = {
  leaveType: { select: { id: true, name: true, paid: true } },
  employee: { select: { id: true, firstNameEn: true, lastNameEn: true } },
  approvals: { orderBy: { decidedAt: 'asc' as const } },
} satisfies Prisma.StaffLeaveRequestInclude;

export type LeaveRequestView = Prisma.StaffLeaveRequestGetPayload<{
  include: typeof REQUEST_INCLUDE;
}>;

@Injectable()
export class LeaveRepository extends TenantRepository {
  // ----- Leave types --------------------------------------------------------
  createType(
    data: Omit<Prisma.StaffLeaveTypeUncheckedCreateInput, 'tenantId'>,
  ): Promise<StaffLeaveType> {
    return this.run(async (tx, tenantId) => {
      const type = await tx.staffLeaveType.create({ data: { ...data, tenantId } });
      await this.writeAudit(tx, tenantId, {
        action: 'staff_leave_type.create',
        entityType: 'StaffLeaveType',
        entityId: type.id,
      });
      return type;
    });
  }
  listTypes(): Promise<StaffLeaveType[]> {
    return this.run((tx) =>
      tx.staffLeaveType.findMany({ where: { deletedAt: null }, orderBy: { name: 'asc' } }),
    );
  }
  /** A leave type's limit facts, including a type that was deleted after requests were made. */
  findTypeLimit(id: string): Promise<LeaveTypeLimit | null> {
    return this.run((tx) =>
      tx.staffLeaveType.findFirst({
        where: { id },
        select: { id: true, paid: true, defaultAnnualDays: true },
      }),
    );
  }
  findType(id: string): Promise<StaffLeaveType | null> {
    return this.run((tx) => tx.staffLeaveType.findFirst({ where: { id, deletedAt: null } }));
  }
  updateType(id: string, data: Prisma.StaffLeaveTypeUncheckedUpdateInput): Promise<StaffLeaveType> {
    return this.run(async (tx, tenantId) => {
      const type = await tx.staffLeaveType.update({ where: { id }, data });
      await this.writeAudit(tx, tenantId, {
        action: 'staff_leave_type.update',
        entityType: 'StaffLeaveType',
        entityId: id,
      });
      return type;
    });
  }
  softDeleteType(id: string): Promise<StaffLeaveType> {
    return this.run(async (tx, tenantId) => {
      const type = await tx.staffLeaveType.update({
        where: { id },
        data: { deletedAt: new Date(), isActive: false },
      });
      await this.writeAudit(tx, tenantId, {
        action: 'staff_leave_type.delete',
        entityType: 'StaffLeaveType',
        entityId: id,
      });
      return type;
    });
  }

  // ----- Balances -----------------------------------------------------------
  employeeExists(employeeId: string): Promise<boolean> {
    return this.run(
      async (tx) =>
        (await tx.employee.findFirst({ where: { id: employeeId, deletedAt: null } })) !== null,
    );
  }
  /**
   * List an employee's balances. First gives the employee this year's days for every active leave
   * type that has yearly days and no balance yet, so the office does not have to enter them one by
   * one. A balance that already exists (for example one the office set by hand) is never changed.
   */
  listBalances(
    employeeId: string,
    year: number,
  ): Promise<Array<StaffLeaveBalance & { leaveType: StaffLeaveType }>> {
    return this.run(async (tx, tenantId) => {
      const types = await tx.staffLeaveType.findMany({
        where: { deletedAt: null, isActive: true, defaultAnnualDays: { not: null } },
        select: { id: true, defaultAnnualDays: true },
      });
      for (const type of types) {
        await this.ensureYearlyBalance(tx, tenantId, employeeId, type, year);
      }
      return tx.staffLeaveBalance.findMany({
        where: { employeeId },
        include: { leaveType: true },
        orderBy: [{ year: 'desc' }, { leaveType: { name: 'asc' } }],
      });
    });
  }

  /**
   * Create the employee's balance for one type and year from the type's yearly days, only when none
   * exists yet. Returns without touching an existing row.
   */
  private async ensureYearlyBalance(
    tx: TxClient,
    tenantId: string,
    employeeId: string,
    type: { id: string; defaultAnnualDays: number | null },
    year: number,
  ): Promise<void> {
    if (type.defaultAnnualDays === null) return;
    const created = await tx.staffLeaveBalance.createMany({
      data: [
        {
          tenantId,
          employeeId,
          leaveTypeId: type.id,
          year,
          entitledDays: type.defaultAnnualDays,
        },
      ],
      skipDuplicates: true,
    });
    if (created.count > 0) {
      await this.writeAudit(tx, tenantId, {
        action: 'staff_leave_balance.auto_fill',
        entityType: 'StaffLeaveBalance',
        metadata: { employeeId, leaveTypeId: type.id, year, entitledDays: type.defaultAnnualDays },
      });
    }
  }

  /** Days left for one employee, type and year (`null` = no limit), after giving yearly days. */
  private async remaining(
    tx: TxClient,
    tenantId: string,
    employeeId: string,
    type: LeaveTypeLimit,
    year: number,
  ): Promise<number | null> {
    await this.ensureYearlyBalance(tx, tenantId, employeeId, type, year);
    const balance = await tx.staffLeaveBalance.findUnique({
      where: { employeeId_leaveTypeId_year: { employeeId, leaveTypeId: type.id, year } },
    });
    return remainingLeaveDays(
      type,
      balance
        ? { entitledDays: Number(balance.entitledDays), usedDays: Number(balance.usedDays) }
        : null,
    );
  }
  setBalance(
    employeeId: string,
    leaveTypeId: string,
    year: number,
    entitledDays: number,
  ): Promise<StaffLeaveBalance> {
    return this.run(async (tx, tenantId) => {
      const balance = await tx.staffLeaveBalance.upsert({
        where: { employeeId_leaveTypeId_year: { employeeId, leaveTypeId, year } },
        create: { tenantId, employeeId, leaveTypeId, year, entitledDays },
        update: { entitledDays },
      });
      await this.writeAudit(tx, tenantId, {
        action: 'staff_leave_balance.set',
        entityType: 'StaffLeaveBalance',
        entityId: balance.id,
        metadata: { employeeId, leaveTypeId, year, entitledDays },
      });
      return balance;
    });
  }

  // ----- Requests -----------------------------------------------------------
  /**
   * Create a request after checking the employee has enough days left in the start date's year.
   * Days already asked for in other pending requests of the same type and year count as taken, so
   * several requests cannot together go past the balance. Runs one at a time per employee so two
   * requests sent together cannot both pass the check.
   */
  createRequest(
    data: Omit<Prisma.StaffLeaveRequestUncheckedCreateInput, 'tenantId'> & {
      employeeId: string;
      startDate: Date;
    },
    type: LeaveTypeLimit,
  ): Promise<LeaveRequestView> {
    const requestedById = TenantContextStore.get()?.actorUserId ?? null;
    return this.runSerialized(`staff-leave:${data.employeeId}`, async (tx, tenantId) => {
      const year = data.startDate.getUTCFullYear();
      const requested = Number(data.workingDays);
      const remaining = await this.remaining(tx, tenantId, data.employeeId, type, year);
      if (remaining !== null) {
        const pending = await tx.staffLeaveRequest.aggregate({
          where: {
            employeeId: data.employeeId,
            leaveTypeId: type.id,
            status: StaffLeaveStatus.PENDING,
            startDate: {
              gte: new Date(Date.UTC(year, 0, 1)),
              lt: new Date(Date.UTC(year + 1, 0, 1)),
            },
          },
          _sum: { workingDays: true },
        });
        const available = remaining - Number(pending._sum.workingDays ?? 0);
        if (!fitsInBalance(available, requested)) {
          throw new BadRequestException(notEnoughDaysMessage(available, requested));
        }
      }
      const request = await tx.staffLeaveRequest.create({
        data: { ...data, tenantId, requestedById },
        include: REQUEST_INCLUDE,
      });
      await this.writeAudit(tx, tenantId, {
        action: 'staff_leave_request.create',
        entityType: 'StaffLeaveRequest',
        entityId: request.id,
        metadata: { employeeId: request.employeeId, workingDays: request.workingDays.toString() },
      });
      return request;
    });
  }

  listRequests(filters: {
    status?: StaffLeaveStatus;
    employeeId?: string;
    take: number;
  }): Promise<LeaveRequestView[]> {
    return this.run((tx) => {
      const where: Prisma.StaffLeaveRequestWhereInput = {};
      if (filters.status) where.status = filters.status;
      if (filters.employeeId) where.employeeId = filters.employeeId;
      return tx.staffLeaveRequest.findMany({
        where,
        include: REQUEST_INCLUDE,
        orderBy: { createdAt: 'desc' },
        take: filters.take,
      });
    });
  }

  findRequest(id: string): Promise<LeaveRequestView | null> {
    return this.run((tx) =>
      tx.staffLeaveRequest.findFirst({ where: { id }, include: REQUEST_INCLUDE }),
    );
  }

  /**
   * Record one approval decision, atomically advancing the request and (on final approval)
   * deducting the balance. `balanceDelta` is applied to the matching year's `usedDays`.
   */
  decide(params: {
    requestId: string;
    employeeId: string;
    year: number;
    level: number;
    decision: LeaveApprovalDecision;
    note: string | undefined;
    newStatus: StaffLeaveStatus;
    newLevel: number;
    balanceDelta: number; // days added to usedDays when finally approved (0 otherwise)
    leaveType: LeaveTypeLimit;
  }): Promise<LeaveRequestView> {
    const approverId = TenantContextStore.get()?.actorUserId ?? null;
    return this.runSerialized(`staff-leave:${params.employeeId}`, async (tx, tenantId) => {
      if (params.balanceDelta > 0) {
        // Check again on final approval: the balance may have changed since the request was made.
        const remaining = await this.remaining(
          tx,
          tenantId,
          params.employeeId,
          params.leaveType,
          params.year,
        );
        if (!fitsInBalance(remaining, params.balanceDelta)) {
          throw new BadRequestException(
            notEnoughDaysMessage(remaining as number, params.balanceDelta),
          );
        }
      }
      const finalised =
        params.newStatus === StaffLeaveStatus.APPROVED ||
        params.newStatus === StaffLeaveStatus.REJECTED;
      // Only move the request on if it is still pending at the level this decision was made for,
      // so two approvers deciding the same level at once cannot both count (or take days twice).
      const moved = await tx.staffLeaveRequest.updateMany({
        where: {
          id: params.requestId,
          status: StaffLeaveStatus.PENDING,
          currentLevel: params.level,
        },
        data: {
          status: params.newStatus,
          currentLevel: params.newLevel,
          ...(finalised ? { decidedAt: new Date() } : {}),
        },
      });
      if (moved.count !== 1) {
        throw new BadRequestException('This request was already decided');
      }
      await tx.staffLeaveApproval.create({
        data: {
          tenantId,
          requestId: params.requestId,
          level: params.level,
          decision: params.decision,
          note: params.note ?? null,
          approverId,
        },
      });
      const request = await tx.staffLeaveRequest.findUniqueOrThrow({
        where: { id: params.requestId },
        include: REQUEST_INCLUDE,
      });
      if (params.balanceDelta !== 0) {
        await this.applyBalanceDelta(
          tx,
          tenantId,
          params.employeeId,
          params.leaveType,
          params.year,
          params.balanceDelta,
        );
      }
      await this.writeAudit(tx, tenantId, {
        action: 'staff_leave_request.decide',
        entityType: 'StaffLeaveRequest',
        entityId: params.requestId,
        metadata: { decision: params.decision, level: params.level, status: params.newStatus },
      });
      return request;
    });
  }

  /**
   * Cancel a request, restoring the balance if it had been approved. The status is read again
   * inside the per-employee lock and the update only applies while it is unchanged, so two cancels
   * sent together cannot both give days back, and a cancel cannot race a final approval.
   */
  cancel(params: {
    requestId: string;
    employeeId: string;
    leaveType: LeaveTypeLimit;
  }): Promise<LeaveRequestView> {
    return this.runSerialized(`staff-leave:${params.employeeId}`, async (tx, tenantId) => {
      const current = await tx.staffLeaveRequest.findFirst({
        where: { id: params.requestId },
        select: { status: true, startDate: true, workingDays: true },
      });
      if (
        !current ||
        current.status === StaffLeaveStatus.CANCELLED ||
        current.status === StaffLeaveStatus.REJECTED
      ) {
        throw new BadRequestException('This request cannot be cancelled');
      }
      const moved = await tx.staffLeaveRequest.updateMany({
        where: { id: params.requestId, status: current.status },
        data: { status: StaffLeaveStatus.CANCELLED, decidedAt: new Date() },
      });
      if (moved.count !== 1) throw new BadRequestException('This request cannot be cancelled');
      if (current.status === StaffLeaveStatus.APPROVED) {
        await this.applyBalanceDelta(
          tx,
          tenantId,
          params.employeeId,
          params.leaveType,
          current.startDate.getUTCFullYear(),
          -Number(current.workingDays),
        );
      }
      await this.writeAudit(tx, tenantId, {
        action: 'staff_leave_request.cancel',
        entityType: 'StaffLeaveRequest',
        entityId: params.requestId,
      });
      return tx.staffLeaveRequest.findUniqueOrThrow({
        where: { id: params.requestId },
        include: REQUEST_INCLUDE,
      });
    });
  }

  private async applyBalanceDelta(
    tx: Prisma.TransactionClient,
    tenantId: string,
    employeeId: string,
    leaveType: LeaveTypeLimit,
    year: number,
    delta: number,
  ): Promise<void> {
    const leaveTypeId = leaveType.id;
    await tx.staffLeaveBalance.upsert({
      where: { employeeId_leaveTypeId_year: { employeeId, leaveTypeId, year } },
      // A missing balance starts from the type's yearly days, not from 0.
      create: {
        tenantId,
        employeeId,
        leaveTypeId,
        year,
        entitledDays: leaveType.defaultAnnualDays ?? 0,
        usedDays: delta,
      },
      update: { usedDays: { increment: delta } },
    });
  }
}
