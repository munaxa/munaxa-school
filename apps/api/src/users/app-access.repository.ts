import {
  BadRequestException,
  ConflictException,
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
import { UsersRepository, type NewAccountSignIn } from './users.repository';

/** What granting app access did. `signIn` is present only when a new account was created. */
export interface AppAccessGrant {
  readonly userId: string;
  readonly email: string;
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
  ): Promise<AppAccessGrant> {
    return this.run(async (tx, tenantId) => {
      const employee = await tx.employee.findFirst({
        where: { id: employeeId, tenantId, deletedAt: null },
      });
      if (!employee) throw new NotFoundException('Employee not found');
      if (employee.userId) throw new ConflictException('This employee already has app access');
      const address = this.address(email ?? employee.personalEmail);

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
      if (roleKeys.every((key) => key === RoleKey.Parent || key === RoleKey.Student)) {
        throw new BadRequestException('Staff need a staff role');
      }

      const account = await this.ensureAccount(tx, tenantId, address, employee, roleKeys);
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
        linked,
      },
    });
    return { ...account, linked };
  }
}
