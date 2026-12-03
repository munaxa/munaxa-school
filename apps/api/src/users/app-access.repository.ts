import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { UserStatus } from '@prisma/client';
import { RoleKey } from '@school/domain';
import { TenantRepository } from '../common/tenant.repository';
import { PrismaService } from '../prisma/prisma.service';
import { TenantConnectionManager } from '../prisma/tenant-connection.service';
import type { TxClient } from '../prisma/tenant.helpers';
import { PasswordService } from '../auth/services/password.service';
import { RbacService } from '../auth/services/rbac.service';
import { linkTeacherFacet } from './app-access.links';
import { assertRolesWithoutEmail, EMPLOYEE_NUMBER } from './without-email';
import { UsersRepository, type NewAccountSignIn } from './users.repository';

/** What granting app access did. `signIn` is present only when a new account was created. */
export interface AppAccessGrant {
  readonly userId: string;
  /** Null for staff with no email, who sign in with the school and their employee number. */
  readonly email: string | null;
  /** Staff with no email: the number they sign in with, which Identity is told about. */
  readonly employeeNumber?: string;
  readonly name: string | undefined;
  readonly created: boolean;
  readonly signIn?: NewAccountSignIn;
  readonly linked: string[];
}

interface Names {
  readonly firstNameEn: string;
  readonly lastNameEn: string;
  readonly firstNameAr: string;
  readonly lastNameAr: string;
}

/**
 * Give a parent, a student or a staff member access to the apps: find or create their School
 * account and connect it to their record, which is what the parent app, the student app, the
 * teacher app and staff self-service look people up by (School walkthrough 29 Nov 2026, C-1).
 *
 * An existing account with the same email (any letter case) is reused and given the role; a new
 * one signs in as `UsersRepository.newAccountSignIn` decides (a temporary School password for
 * families; a Munaxa invitation for staff of a school that signs in with Munaxa). A record already
 * connected, or an account already connected to another record of the same kind, is refused rather
 * than moved.
 */
@Injectable()
export class AppAccessRepository extends TenantRepository {
  constructor(
    prisma: PrismaService,
    connections: TenantConnectionManager,
    private readonly passwords: PasswordService,
    private readonly rbac: RbacService,
    private readonly users: UsersRepository,
  ) {
    super(prisma, connections);
  }

  grantParent(parentId: string, email?: string): Promise<AppAccessGrant> {
    return this.run(async (tx, tenantId) => {
      const parent = await tx.parent.findFirst({
        where: { id: parentId, tenantId, deletedAt: null },
      });
      if (!parent) throw new NotFoundException('Parent not found');
      if (parent.userId) throw new ConflictException('This parent already has app access');
      const address = this.address(email ?? parent.email);
      const account = await this.ensureAccount(tx, tenantId, address, parent, [RoleKey.Parent]);
      const clash = await tx.parent.findFirst({
        where: { userId: account.userId },
        select: { id: true },
      });
      if (clash) throw new ConflictException('That account already belongs to another parent');
      await tx.parent.update({ where: { id: parent.id }, data: { userId: account.userId } });
      if (!parent.email)
        await tx.parent.update({ where: { id: parent.id }, data: { email: address } });
      return this.finish(tx, tenantId, 'parent', parent.id, account, [`parent:${parent.id}`]);
    });
  }

  grantStudent(studentId: string, email: string): Promise<AppAccessGrant> {
    return this.run(async (tx, tenantId) => {
      const student = await tx.student.findFirst({
        where: { id: studentId, tenantId, deletedAt: null },
      });
      if (!student) throw new NotFoundException('Student not found');
      if (student.userId) throw new ConflictException('This student already has app access');
      const address = this.address(email);
      const account = await this.ensureAccount(tx, tenantId, address, student, [RoleKey.Student]);
      const clash = await tx.student.findFirst({
        where: { userId: account.userId },
        select: { id: true },
      });
      if (clash) throw new ConflictException('That account already belongs to another student');
      await tx.student.update({ where: { id: student.id }, data: { userId: account.userId } });
      return this.finish(tx, tenantId, 'student', student.id, account, [`student:${student.id}`]);
    });
  }

  /**
   * `roleIds` empty: the Teacher role when the employee teaches, otherwise a role must be chosen.
   */
  grantEmployee(
    employeeId: string,
    email?: string,
    roleIds: string[] = [],
    withoutEmail = false,
  ): Promise<AppAccessGrant> {
    return this.run(async (tx, tenantId) => {
      const employee = await tx.employee.findFirst({
        where: { id: employeeId, tenantId, deletedAt: null },
      });
      if (!employee) throw new NotFoundException('Employee not found');
      if (employee.userId) throw new ConflictException('This employee already has app access');
      if (withoutEmail && email !== undefined) {
        throw new BadRequestException('Give an email or choose no email, not both');
      }
      const address = withoutEmail ? null : this.address(email ?? employee.personalEmail);

      let roleKeys: string[];
      if (roleIds.length > 0) {
        roleKeys = (
          await tx.role.findMany({
            where: { tenantId, id: { in: roleIds } },
            select: { key: true },
          })
        ).map((role) => role.key);
        if (roleKeys.length !== roleIds.length) throw new BadRequestException('Unknown role');
      } else {
        const teacher = await tx.teacher.findUnique({ where: { employeeId: employee.id } });
        if (!teacher || teacher.deletedAt) {
          throw new BadRequestException('Choose the role this person has at the school');
        }
        roleKeys = [RoleKey.Teacher];
      }
      // The Salary viewer role (owner, 3 Dec 2026) is given only from Users and roles, where nobody
      // can give it to themselves. App access may not carry it, or an administrator could send
      // their own address here (review N-2).
      if (roleKeys.includes(RoleKey.SalaryViewer)) {
        throw new ForbiddenException('Give the Salary viewer role from Users and roles');
      }
      if (roleKeys.every((key) => key === RoleKey.Parent || key === RoleKey.Student)) {
        throw new BadRequestException('Staff need a staff role');
      }

      const account =
        address === null
          ? await this.accountWithoutEmail(tx, tenantId, employee, roleKeys)
          : await this.ensureAccount(tx, tenantId, address, employee, roleKeys);
      const clash = await tx.employee.findFirst({
        where: { userId: account.userId },
        select: { id: true },
      });
      if (clash) throw new ConflictException('That account already belongs to another employee');
      await tx.employee.update({ where: { id: employee.id }, data: { userId: account.userId } });
      const linked = [`employee:${employee.id}`];
      const teacher = await linkTeacherFacet(tx, employee.id, account.userId);
      if (teacher) linked.push(`teacher:${teacher}`);
      return this.finish(tx, tenantId, 'employee', employee.id, account, linked);
    });
  }

  private address(raw: string | null | undefined): string {
    const email = (raw ?? '').trim().toLowerCase();
    if (!/^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(email) || email.length > 254) {
      throw new BadRequestException('An email address is needed to give app access');
    }
    return email;
  }

  /** Find the account with this email (and give it the roles) or create it. */
  private async ensureAccount(
    tx: TxClient,
    tenantId: string,
    email: string,
    names: Names,
    roleKeys: readonly string[],
  ): Promise<Omit<AppAccessGrant, 'linked'>> {
    const name =
      [names.firstNameEn, names.lastNameEn].filter(Boolean).join(' ').trim() || undefined;
    const existing = await tx.user.findMany({
      where: { tenantId, deletedAt: null, email: { equals: email, mode: 'insensitive' } },
      take: 2,
    });
    if (existing.length > 1) throw new ConflictException('Two accounts use this email address');
    const [found] = existing;
    if (found) {
      for (const key of roleKeys)
        await this.rbac.assignRole(tx, tenantId, found.id, key as RoleKey);
      return { userId: found.id, email: found.email, name, created: false };
    }

    const signIn = await this.users.newAccountSignIn(tx, tenantId, roleKeys);
    const created = await tx.user.create({
      data: {
        tenantId,
        email,
        firstNameEn: names.firstNameEn,
        lastNameEn: names.lastNameEn,
        firstNameAr: names.firstNameAr,
        lastNameAr: names.lastNameAr,
        status: signIn.kind === 'munaxa' ? UserStatus.INVITED : UserStatus.ACTIVE,
        passwordHash:
          signIn.kind === 'school-password'
            ? await this.passwords.hash(signIn.temporaryPassword)
            : null,
        mustChangePassword: signIn.kind === 'school-password',
      },
    });
    for (const key of roleKeys)
      await this.rbac.assignRole(tx, tenantId, created.id, key as RoleKey);
    return { userId: created.id, email, name, created: true, signIn };
  }

  /**
   * A new account with no email for a staff member who signs in with the school and their
   * employee number at Munaxa (owner request, 2 Dec 2026; Identity ADR-0015). Only where the school
   * signs in with Munaxa, only with the record's own employee number, and never with a role that
   * runs the school (their administrator hands out setup codes, so could otherwise take it over).
   */
  private async accountWithoutEmail(
    tx: TxClient,
    tenantId: string,
    employee: Names & { readonly employeeNumber: string | null },
    roleKeys: readonly string[],
  ): Promise<Omit<AppAccessGrant, 'linked'>> {
    const number = employee.employeeNumber?.trim() ?? '';
    if (!EMPLOYEE_NUMBER.test(number)) {
      throw new BadRequestException(
        'Give this employee an employee number (letters and digits) before access without email',
      );
    }
    await assertRolesWithoutEmail(tx, tenantId, roleKeys);
    const signIn = await this.users.newAccountSignIn(tx, tenantId, roleKeys);
    if (signIn.kind !== 'munaxa') {
      throw new BadRequestException('Staff without email need this school to sign in with Munaxa');
    }
    const name =
      [employee.firstNameEn, employee.lastNameEn].filter(Boolean).join(' ').trim() || undefined;
    const created = await tx.user.create({
      data: {
        tenantId,
        email: null,
        firstNameEn: employee.firstNameEn,
        lastNameEn: employee.lastNameEn,
        firstNameAr: employee.firstNameAr,
        lastNameAr: employee.lastNameAr,
        status: UserStatus.INVITED,
        passwordHash: null,
        mustChangePassword: false,
      },
    });
    for (const key of roleKeys)
      await this.rbac.assignRole(tx, tenantId, created.id, key as RoleKey);
    return {
      userId: created.id,
      email: null,
      employeeNumber: number,
      name,
      created: true,
      signIn,
    };
  }

  private async finish(
    tx: TxClient,
    tenantId: string,
    kind: 'parent' | 'student' | 'employee',
    recordId: string,
    account: Omit<AppAccessGrant, 'linked'>,
    linked: string[],
  ): Promise<AppAccessGrant> {
    await this.writeAudit(tx, tenantId, {
      action: `${kind}.app_access.grant`,
      entityType: kind === 'parent' ? 'Parent' : kind === 'student' ? 'Student' : 'Employee',
      entityId: recordId,
      metadata: {
        userId: account.userId,
        created: account.created,
        signIn: account.signIn?.kind ?? 'existing',
        withoutEmail: account.email === null,
        linked,
      },
    });
    return { ...account, linked };
  }
}
