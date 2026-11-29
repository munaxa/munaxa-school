import type { TxClient } from '../prisma/tenant.helpers';
import { usesSchoolPassword } from '../auth/services/staff-password-sign-in';

/** A people record a new account could be connected to, shown to the administrator to confirm. */
export interface LinkCandidate {
  readonly kind: 'parent' | 'employee';
  readonly id: string;
  readonly name: string;
}

/**
 * The records a new School account with this email and these roles could be connected to: exactly
 * one record with that address, not yet connected to any account.
 *
 * - An account holding the Parent role: the parent record with that `email`.
 * - A staff account (any role other than Parent or Student): the employee record with that
 *   `personalEmail`.
 *
 * Those emails are written by the registrar and HR, who need not hold `user:manage`, so nothing is
 * connected on their say alone: the administrator creating the account sees these and confirms
 * each one (`linkUserToRecords`, review L-4). Students have no email on their record, so they are
 * only ever connected explicitly (`AppAccessRepository.grantStudent`).
 */
export async function findLinkCandidates(
  tx: TxClient,
  tenantId: string,
  email: string,
  roleKeys: readonly string[],
): Promise<LinkCandidate[]> {
  const candidates: LinkCandidate[] = [];
  const address = { equals: email.trim(), mode: 'insensitive' as const };
  const fullName = (r: { firstNameEn: string; lastNameEn: string }) =>
    [r.firstNameEn, r.lastNameEn].filter(Boolean).join(' ').trim();

  if (roleKeys.includes('Parent')) {
    const parents = await tx.parent.findMany({
      where: { tenantId, deletedAt: null, email: address },
      select: { id: true, userId: true, firstNameEn: true, lastNameEn: true },
      take: 2,
    });
    const [parent] = parents;
    if (parents.length === 1 && parent && parent.userId === null) {
      candidates.push({ kind: 'parent', id: parent.id, name: fullName(parent) });
    }
  }

  if (roleKeys.length > 0 && !usesSchoolPassword(roleKeys)) {
    const employees = await tx.employee.findMany({
      where: { tenantId, deletedAt: null, personalEmail: address },
      select: { id: true, userId: true, firstNameEn: true, lastNameEn: true },
      take: 2,
    });
    const [employee] = employees;
    if (employees.length === 1 && employee && employee.userId === null) {
      candidates.push({ kind: 'employee', id: employee.id, name: fullName(employee) });
    }
  }
  return candidates;
}

/**
 * Connect a new School account to the records the administrator confirmed (`kind:id`). Only a
 * confirmed record that is still a candidate (`findLinkCandidates`, checked again here, inside the
 * same transaction) is connected; anything else is ignored. An employee's teacher facet follows.
 * Returns what was connected, as `kind:id`.
 */
export async function linkUserToRecords(
  tx: TxClient,
  tenantId: string,
  userId: string,
  email: string,
  roleKeys: readonly string[],
  confirmed: readonly string[],
): Promise<string[]> {
  if (confirmed.length === 0) return [];
  const linked: string[] = [];
  for (const candidate of await findLinkCandidates(tx, tenantId, email, roleKeys)) {
    const key = `${candidate.kind}:${candidate.id}`;
    if (!confirmed.includes(key)) continue;
    if (candidate.kind === 'parent') {
      await tx.parent.update({ where: { id: candidate.id }, data: { userId } });
      linked.push(key);
    } else {
      await tx.employee.update({ where: { id: candidate.id }, data: { userId } });
      linked.push(key);
      const teacher = await linkTeacherFacet(tx, candidate.id, userId);
      if (teacher) linked.push(`teacher:${teacher}`);
    }
  }
  return linked;
}

/** Connect an employee's open teacher facet to the account, when it has none. Returns its id. */
export async function linkTeacherFacet(
  tx: TxClient,
  employeeId: string,
  userId: string,
): Promise<string | null> {
  const teacher = await tx.teacher.findUnique({
    where: { employeeId },
    select: { id: true, userId: true, deletedAt: true },
  });
  if (!teacher || teacher.deletedAt !== null || teacher.userId !== null) return null;
  const taken = await tx.teacher.findFirst({ where: { userId }, select: { id: true } });
  if (taken) return null;
  await tx.teacher.update({ where: { id: teacher.id }, data: { userId } });
  return teacher.id;
}
