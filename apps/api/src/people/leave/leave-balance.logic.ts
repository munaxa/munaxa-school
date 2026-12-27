/**
 * Leave balance rules for staff leave. Pure and dependency-free so the rule is unit-testable and
 * shared by request creation and final approval.
 *
 * A leave type is limited by a balance only when it is paid AND it has yearly days: either the
 * type's `defaultAnnualDays` is set, or the office entered a balance with entitled days above zero.
 * Unpaid leave, and paid types the school never gave yearly days to (for example an open sick-leave
 * type), are never blocked for lack of balance. Older balance rows that only recorded used days
 * (entitled 0, no yearly days on the type) therefore stay unlimited, as they were before.
 */

export interface LeaveTypeLimitInput {
  paid: boolean;
  defaultAnnualDays: number | null;
}

export interface LeaveBalanceInput {
  entitledDays: number;
  usedDays: number;
}

/**
 * Days still available for one employee, type and year, or `null` when the type has no limit.
 * With no balance row yet, the type's yearly days are what the employee will be given.
 */
export function remainingLeaveDays(
  type: LeaveTypeLimitInput,
  balance: LeaveBalanceInput | null,
): number | null {
  if (!type.paid) return null;
  const hasYearlyDays = type.defaultAnnualDays !== null;
  if (balance && (balance.entitledDays > 0 || hasYearlyDays)) {
    return balance.entitledDays - balance.usedDays;
  }
  if (type.defaultAnnualDays !== null) return type.defaultAnnualDays;
  return null;
}

/** Whether `requestedDays` fits in `remaining` (always true when the type has no limit). */
export function fitsInBalance(remaining: number | null, requestedDays: number): boolean {
  if (remaining === null) return true;
  // Balances are stored to 2 decimals; compare in hundredths to avoid float noise.
  return Math.round(requestedDays * 100) <= Math.round(remaining * 100);
}

/** Plain-words message for a request that does not fit. */
export function notEnoughDaysMessage(remaining: number, requestedDays: number): string {
  const left = Math.max(0, Math.round(remaining * 100) / 100);
  return `Not enough leave days left: ${left} ${left === 1 ? 'day' : 'days'} left, this request needs ${requestedDays}.`;
}
