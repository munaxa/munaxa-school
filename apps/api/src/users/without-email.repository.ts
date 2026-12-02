import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { UserStatus } from '@prisma/client';
import { TenantRepository } from '../common/tenant.repository';
import { PrismaService } from '../prisma/prisma.service';
import { TenantConnectionManager } from '../prisma/tenant-connection.service';
import type { TxClient } from '../prisma/tenant.helpers';
import { RbacService } from '../auth/services/rbac.service';
import { IdentitySignInService } from '../auth/identity-sign-in/identity-sign-in.service';
import { PRIVILEGED_WITHOUT_EMAIL, privilegedWithoutEmail } from './without-email';

/** How recent the administrator's own sign-in must be to give a setup code. */
const RECENT_SIGN_IN_MS = 15 * 60 * 1000;
export const SIGN_IN_AGAIN = 'Sign in again to give a setup code';

/** Which school's Identity client to ask, and about whom. */
export interface WithoutEmailTarget {
  readonly school: string;
  readonly organisation: string | null;
  readonly employeeNumber: string;
  readonly sub: string | null;
}

/**
 * Staff with no email (owner request, 2 Dec 2026; Identity ADR-0015): adding them at Identity by
 * their employee number, remembering Identity's subject so their sign-in finds them, and the
 * one-time setup code their administrator hands over so they choose their own password.
 */
@Injectable()
export class StaffWithoutEmailRepository extends TenantRepository {
  constructor(
    prisma: PrismaService,
    connections: TenantConnectionManager,
    private readonly rbac: RbacService,
    private readonly identity: IdentitySignInService,
  ) {
    super(prisma, connections);
  }

  /** The school, organisation and number to (re)add this account at Identity with. */
  target(id: string): Promise<WithoutEmailTarget> {
    return this.run((tx, tenantId) => this.load(tx, tenantId, id));
  }

  /** Remember Identity's subject for this account; never moves one already remembered. */
  remember(id: string, sub: string): Promise<void> {
    return this.run(async (tx, tenantId) => {
      const user = await tx.user.findFirstOrThrow({
        where: { id, tenantId, deletedAt: null, email: null },
        select: { identitySubject: true },
      });
      if (user.identitySubject === sub) return;
      if (user.identitySubject !== null) {
        throw new ConflictException('This account is already connected to a Munaxa sign-in');
      }
      const taken = await tx.user.findFirst({
        where: { tenantId, identitySubject: sub },
        select: { id: true },
      });
      if (taken) throw new ConflictException('That Munaxa sign-in belongs to another account');
      await tx.user.update({ where: { id }, data: { identitySubject: sub } });
      await this.writeAudit(tx, tenantId, {
        action: 'user.munaxa_without_email.added',
        entityType: 'User',
        entityId: id,
      });
    });
  }

  /**
   * Whom a setup code is for, checked now: an account of this school with no email, added at
   * Identity, not disabled, not the administrator's own, and holding no role that runs the school.
   */
  setupCodeTarget(id: string, callerId: string): Promise<WithoutEmailTarget & { sub: string }> {
    return this.run(async (tx, tenantId) => {
      if (id === callerId) throw new BadRequestException('You cannot give yourself a setup code');
      // A setup code is a password reset: only from a recent sign-in, not a long-lived session that
      // someone else might be using (security review L-8).
      const caller = await tx.user.findFirst({
        where: { id: callerId, tenantId, deletedAt: null },
        select: { lastLoginAt: true },
      });
      if (!caller?.lastLoginAt || Date.now() - caller.lastLoginAt.getTime() > RECENT_SIGN_IN_MS) {
        throw new ForbiddenException(SIGN_IN_AGAIN);
      }
      const target = await this.load(tx, tenantId, id);
      const user = await tx.user.findFirstOrThrow({ where: { id }, select: { status: true } });
      if (user.status === UserStatus.DISABLED || user.status === UserStatus.SUSPENDED) {
        throw new BadRequestException('This account is not active');
      }
      if (target.sub === null) {
        throw new BadRequestException('This account is not added at Munaxa yet; try again first');
      }
      const { roles } = await this.rbac.loadUserAuthz(tx, id);
      if (await privilegedWithoutEmail(tx, tenantId, roles)) {
        throw new BadRequestException(PRIVILEGED_WITHOUT_EMAIL);
      }
      await this.writeAudit(tx, tenantId, {
        action: 'user.setup_code.issue',
        entityType: 'User',
        entityId: id,
      });
      return { ...target, sub: target.sub };
    });
  }

  private async load(tx: TxClient, tenantId: string, id: string): Promise<WithoutEmailTarget> {
    const user = await tx.user.findFirstOrThrow({
      where: { id, tenantId, deletedAt: null },
      select: { email: true, identitySubject: true },
    });
    if (user.email !== null) throw new BadRequestException('This account signs in with its email');
    const [employee, tenant] = await Promise.all([
      tx.employee.findFirst({
        where: { userId: id, tenantId, deletedAt: null },
        select: { employeeNumber: true },
      }),
      tx.tenant.findUnique({
        where: { id: tenantId },
        select: { slug: true, identityOrganisation: true },
      }),
    ]);
    if (!employee?.employeeNumber || !tenant) {
      throw new BadRequestException('This account has no employee number');
    }
    if (!this.identity.offers(tenant.slug, tenant.identityOrganisation)) {
      throw new BadRequestException('This school does not sign in with Munaxa');
    }
    return {
      school: tenant.slug,
      organisation: tenant.identityOrganisation,
      employeeNumber: employee.employeeNumber,
      sub: user.identitySubject,
    };
  }
}
