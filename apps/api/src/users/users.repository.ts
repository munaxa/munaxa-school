import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { UserStatus } from '@prisma/client';
import { TenantRepository } from '../common/tenant.repository';
import { PrismaService } from '../prisma/prisma.service';
import { TenantConnectionManager } from '../prisma/tenant-connection.service';
import type { TxClient } from '../prisma/tenant.helpers';
import { PasswordService } from '../auth/services/password.service';
import { RbacService } from '../auth/services/rbac.service';
import { IdentitySignInService } from '../auth/identity-sign-in/identity-sign-in.service';
import { usesSchoolPassword } from '../auth/services/staff-password-sign-in';
import type { CreateUserDto, SetUserRolesDto, UpdateUserDto } from './users.dto';
import { findLinkCandidates, linkUserToRecords, type LinkCandidate } from './app-access.links';
import { assertRolesWithoutEmail } from './without-email';

export interface UserSummary {
  id: string;
  /** Null for staff with no email, who sign in with their employee number at Munaxa. */
  email: string | null;
  username: string | null;
  firstNameEn: string | null;
  lastNameEn: string | null;
  firstNameAr: string | null;
  lastNameAr: string | null;
  phone: string | null;
  status: UserStatus;
  mustChangePassword: boolean;
  lastLoginAt: string | null;
  roles: Array<{ id: string; key: string; nameEn: string | null }>;
  /** Signed in with Munaxa at least once (School knows their Munaxa account). */
  munaxaLinked: boolean;
}

/**
 * How a newly created account signs in. `school-password`: a one-time temporary password, shown
 * to the admin once and emailed. `munaxa`: staff of a school that signs in with Munaxa get no
 * School password at all; the caller asks Identity to invite them (`school` is the slug to ask as).
 */
export type NewAccountSignIn =
  | { readonly kind: 'school-password'; readonly temporaryPassword: string }
  | {
      readonly kind: 'munaxa';
      readonly school: string;
      /** The school's own Identity organisation, when the deployment's client serves it. */
      readonly organisation: string | null;
    };

/** Tenant-scoped staff/user administration (RLS-enforced). */
@Injectable()
export class UsersRepository extends TenantRepository {
  constructor(
    prisma: PrismaService,
    connections: TenantConnectionManager,
    private readonly passwords: PasswordService,
    private readonly rbac: RbacService,
    private readonly identity: IdentitySignInService,
  ) {
    super(prisma, connections);
  }

  list(): Promise<UserSummary[]> {
    return this.run(async (tx, tenantId) => {
      const users = await tx.user.findMany({
        where: { tenantId, deletedAt: null },
        include: {
          userRoles: { include: { role: { select: { id: true, key: true, nameEn: true } } } },
        },
        orderBy: { createdAt: 'desc' },
      });
      return users.map((u) => this.toSummary(u));
    });
  }

  /**
   * Provision a new account. Parents and students (and every account in a school that does not sign
   * in with Munaxa) get a one-time temporary password, returned to the admin once. Staff of a school
   * that signs in with Munaxa get no School password: the controller asks Identity to invite them.
   * The account is connected to the parent or employee records the administrator confirmed from
   * `linkCandidates` (C-1, School walkthrough 29 Nov 2026; review L-4).
   */
  create(
    dto: CreateUserDto,
  ): Promise<{ user: UserSummary; signIn: NewAccountSignIn; linked: string[] }> {
    return this.run(async (tx, tenantId) => {
      const email = dto.email.trim().toLowerCase();
      await this.assertEmailFree(tx, tenantId, email);

      const username = normalizeUsername(dto.username);
      if (username) await this.assertUsernameFree(tx, tenantId, username);

      const roleKeys = (
        await tx.role.findMany({
          where: { tenantId, id: { in: dto.roleIds } },
          select: { key: true },
        })
      ).map((role) => role.key);
      const signIn = await this.newAccountSignIn(tx, tenantId, roleKeys);
      const passwordHash =
        signIn.kind === 'school-password'
          ? await this.passwords.hash(signIn.temporaryPassword)
          : null;
      const created = await tx.user.create({
        data: {
          tenantId,
          email,
          username,
          firstNameEn: dto.firstNameEn ?? null,
          lastNameEn: dto.lastNameEn ?? null,
          firstNameAr: dto.firstNameAr ?? null,
          lastNameAr: dto.lastNameAr ?? null,
          phone: dto.phone ?? null,
          status: signIn.kind === 'munaxa' ? UserStatus.INVITED : UserStatus.ACTIVE,
          passwordHash,
          mustChangePassword: signIn.kind === 'school-password',
        },
      });
      await this.rbac.setUserRoles(tx, tenantId, created.id, dto.roleIds);
      const linked = await linkUserToRecords(
        tx,
        tenantId,
        created.id,
        email,
        roleKeys,
        dto.linkRecords ?? [],
      );
      await this.writeAudit(tx, tenantId, {
        action: 'user.create',
        entityType: 'User',
        entityId: created.id,
        metadata: { email, roleIds: dto.roleIds, signIn: signIn.kind, linked },
      });
      return { user: await this.loadSummary(tx, tenantId, created.id), signIn, linked };
    });
  }

  /** The records a new account with this email and these roles could be connected to. */
  linkCandidates(email: string, roleIds: readonly string[]): Promise<LinkCandidate[]> {
    return this.run(async (tx, tenantId) => {
      const roleKeys = (
        await tx.role.findMany({
          where: { tenantId, id: { in: [...roleIds] } },
          select: { key: true },
        })
      ).map((role) => role.key);
      return findLinkCandidates(tx, tenantId, email.trim().toLowerCase(), roleKeys);
    });
  }

  /** How an account with these roles, created now in this school, will sign in. */
  async newAccountSignIn(
    tx: TxClient,
    tenantId: string,
    roleKeys: readonly string[],
  ): Promise<NewAccountSignIn> {
    if (!usesSchoolPassword(roleKeys)) {
      const tenant = await tx.tenant.findUnique({
        where: { id: tenantId },
        select: { slug: true, identityOrganisation: true },
      });
      if (tenant && this.identity.offers(tenant.slug, tenant.identityOrganisation))
        return {
          kind: 'munaxa',
          school: tenant.slug,
          organisation: tenant.identityOrganisation,
        };
    }
    return { kind: 'school-password', temporaryPassword: this.passwords.generateTemporary() };
  }

  /**
   * The school slug and email to re-send a staff member's Munaxa invitation for, or a 400 when this
   * account does not sign in with Munaxa here.
   */
  invitationTarget(
    id: string,
  ): Promise<{ school: string; email: string; organisation: string | null }> {
    return this.run(async (tx, tenantId) => {
      const user = await tx.user.findFirstOrThrow({
        where: { id, tenantId, deletedAt: null },
        select: { email: true, userRoles: { select: { role: { select: { key: true } } } } },
      });
      const roleKeys = user.userRoles.map((ur) => ur.role.key);
      const tenant = await tx.tenant.findUnique({
        where: { id: tenantId },
        select: { slug: true, identityOrganisation: true },
      });
      if (
        usesSchoolPassword(roleKeys) ||
        !tenant ||
        !this.identity.offers(tenant.slug, tenant.identityOrganisation)
      ) {
        throw new BadRequestException('This account does not sign in with Munaxa at this school');
      }
      await this.writeAudit(tx, tenantId, {
        action: 'user.munaxa_invitation.resend',
        entityType: 'User',
        entityId: id,
      });
      if (user.email === null) {
        // No email (signs in with the employee number): there is no invitation to send; the
        // administrator gives a setup code instead.
        throw new BadRequestException('This account has no email; give a setup code instead');
      }
      return { school: tenant.slug, email: user.email, organisation: tenant.identityOrganisation };
    });
  }

  update(id: string, dto: UpdateUserDto): Promise<UserSummary> {
    return this.run(async (tx, tenantId) => {
      const current = await tx.user.findFirstOrThrow({ where: { id, tenantId, deletedAt: null } });
      if (dto.email !== undefined && current.email === null) {
        // Their Munaxa sign-in has no address (Identity ADR-0015); an address here would not reach it.
        throw new BadRequestException('This person signs in with their employee number');
      }
      let username: string | undefined;
      if (dto.username !== undefined) {
        username = normalizeUsername(dto.username) ?? undefined;
        if (username) await this.assertUsernameFree(tx, tenantId, username, id);
      }
      if (dto.email !== undefined) await this.assertEmailFree(tx, tenantId, dto.email, id);
      await tx.user.update({
        where: { id },
        data: {
          ...(dto.email !== undefined ? { email: dto.email } : {}),
          ...(dto.username !== undefined ? { username: username ?? null } : {}),
          ...(dto.firstNameEn !== undefined ? { firstNameEn: dto.firstNameEn } : {}),
          ...(dto.lastNameEn !== undefined ? { lastNameEn: dto.lastNameEn } : {}),
          ...(dto.firstNameAr !== undefined ? { firstNameAr: dto.firstNameAr } : {}),
          ...(dto.lastNameAr !== undefined ? { lastNameAr: dto.lastNameAr } : {}),
          ...(dto.phone !== undefined ? { phone: dto.phone } : {}),
          ...(dto.status !== undefined ? { status: dto.status } : {}),
        },
      });
      // A suspended/disabled account should not keep live sessions.
      if (dto.status === UserStatus.SUSPENDED || dto.status === UserStatus.DISABLED) {
        await tx.refreshToken.updateMany({
          where: { userId: id, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      }
      await this.writeAudit(tx, tenantId, {
        action: 'user.update',
        entityType: 'User',
        entityId: id,
        metadata: { status: dto.status ?? null },
      });
      return this.loadSummary(tx, tenantId, id);
    });
  }

  setRoles(id: string, dto: SetUserRolesDto, callerId: string): Promise<UserSummary> {
    return this.run(async (tx, tenantId) => {
      const user = await tx.user.findFirstOrThrow({ where: { id, tenantId, deletedAt: null } });
      if (id === callerId) {
        // Salaries are seen only with the Salary viewer role (owner, 3 Dec 2026), and nobody gives
        // it to themselves: another administrator must. Keeping a role already held is allowed.
        const [salaryViewer, held] = await Promise.all([
          tx.role.findFirst({ where: { tenantId, key: 'SalaryViewer' }, select: { id: true } }),
          tx.userRole.findMany({ where: { tenantId, userId: id }, select: { roleId: true } }),
        ]);
        const alreadyHeld = held.some((role) => role.roleId === salaryViewer?.id);
        if (salaryViewer !== null && dto.roleIds.includes(salaryViewer.id) && !alreadyHeld) {
          throw new ForbiddenException(
            'Another administrator must give you the Salary viewer role',
          );
        }
      }
      if (user.email === null) {
        // No email: their administrator hands out setup codes, so no role that runs the school.
        const keys = await tx.role.findMany({
          where: { tenantId, id: { in: dto.roleIds } },
          select: { key: true },
        });
        await assertRolesWithoutEmail(
          tx,
          tenantId,
          keys.map((role) => role.key),
        );
      }
      await this.rbac.setUserRoles(tx, tenantId, id, dto.roleIds);
      await this.writeAudit(tx, tenantId, {
        action: 'user.roles.set',
        entityType: 'User',
        entityId: id,
        metadata: { roleIds: dto.roleIds },
      });
      return this.loadSummary(tx, tenantId, id);
    });
  }

  /** Reset to a fresh temporary password and revoke sessions; returns the new password once. */
  resetPassword(
    id: string,
  ): Promise<{ temporaryPassword: string; email: string | null; name?: string }> {
    return this.run(async (tx, tenantId) => {
      const target = await tx.user.findFirstOrThrow({
        where: { id, tenantId, deletedAt: null },
        select: { email: true, firstNameEn: true, lastNameEn: true, username: true },
      });
      if (target.email === null) {
        throw new BadRequestException('This person has no email; give them a setup code instead');
      }
      const temporaryPassword = this.passwords.generateTemporary();
      const passwordHash = await this.passwords.hash(temporaryPassword);
      const now = new Date();
      // 24h temporary-password window, matching the self-service Forgot Password flow.
      const expiresAt = new Date(now.getTime() + 24 * 60 * 60 * 1000);
      await tx.user.update({
        where: { id },
        data: {
          passwordHash,
          mustChangePassword: true,
          passwordUpdatedAt: now,
          passwordResetIssuedAt: now,
          passwordResetExpiresAt: expiresAt,
        },
      });
      await tx.refreshToken.updateMany({
        where: { userId: id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await this.writeAudit(tx, tenantId, {
        action: 'user.password.reset',
        entityType: 'User',
        entityId: id,
      });
      const name =
        [target.firstNameEn, target.lastNameEn].filter(Boolean).join(' ').trim() ||
        target.username ||
        undefined;
      return { temporaryPassword, email: target.email, name };
    });
  }

  /** Reject an email already used by another user in the tenant (friendly 400 vs raw P2002). */
  private async assertEmailFree(
    tx: TxClient,
    tenantId: string,
    email: string,
    exceptUserId?: string,
  ): Promise<void> {
    const clash = await tx.user.findFirst({
      where: {
        tenantId,
        email: { equals: email.trim(), mode: 'insensitive' },
        ...(exceptUserId ? { id: { not: exceptUserId } } : {}),
      },
      select: { id: true },
    });
    if (clash) throw new BadRequestException('A user with this email already exists');
  }

  /** Reject a username already taken by another user in the tenant (friendly 400 vs raw P2002). */
  private async assertUsernameFree(
    tx: TxClient,
    tenantId: string,
    username: string,
    exceptUserId?: string,
  ): Promise<void> {
    const clash = await tx.user.findFirst({
      where: {
        tenantId,
        username,
        ...(exceptUserId ? { id: { not: exceptUserId } } : {}),
      },
      select: { id: true },
    });
    if (clash) throw new BadRequestException('This username is already taken at this school');
  }

  private async loadSummary(tx: TxClient, tenantId: string, id: string): Promise<UserSummary> {
    const u = await tx.user.findFirstOrThrow({
      where: { id, tenantId },
      include: {
        userRoles: { include: { role: { select: { id: true, key: true, nameEn: true } } } },
      },
    });
    return this.toSummary(u);
  }

  private toSummary(u: {
    id: string;
    email: string | null;
    username: string | null;
    firstNameEn: string | null;
    lastNameEn: string | null;
    firstNameAr: string | null;
    lastNameAr: string | null;
    phone: string | null;
    status: UserStatus;
    mustChangePassword: boolean;
    lastLoginAt: Date | null;
    identitySubject: string | null;
    userRoles: Array<{ role: { id: string; key: string; nameEn: string | null } }>;
  }): UserSummary {
    return {
      id: u.id,
      email: u.email,
      username: u.username,
      firstNameEn: u.firstNameEn,
      lastNameEn: u.lastNameEn,
      firstNameAr: u.firstNameAr,
      lastNameAr: u.lastNameAr,
      phone: u.phone,
      status: u.status,
      mustChangePassword: u.mustChangePassword,
      lastLoginAt: u.lastLoginAt ? u.lastLoginAt.toISOString() : null,
      roles: u.userRoles.map((ur) => ur.role),
      munaxaLinked: u.identitySubject !== null,
    };
  }
}

/** Normalize a username to a lowercase handle; empty/whitespace becomes null (no username). */
function normalizeUsername(raw: string | undefined): string | null {
  const v = raw?.trim().toLowerCase();
  return v ? v : null;
}
