import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { TenantRepository } from '../common/tenant.repository';
import { PrismaService } from '../prisma/prisma.service';
import { TenantConnectionManager } from '../prisma/tenant-connection.service';
import { IdentitySignInService } from '../auth/identity-sign-in/identity-sign-in.service';
import type { PasswordRule } from '../auth/identity-sign-in/sign-in-rule';

/** How recent the administrator's own sign-in must be to change how people sign in. */
const RECENT_SIGN_IN_MS = 15 * 60 * 1000;
export const SIGN_IN_AGAIN_FOR_RULE = 'Sign in again to change how people sign in';

/** Which school's Identity client to ask. */
export interface SignInRuleTarget {
  readonly school: string;
  readonly organisation: string | null;
}

/**
 * The school's side of the passkey setting (School ADR-0004): which Identity client serves this
 * school, whether the administrator signed in recently enough to change it, and School's own audit
 * line. Identity keeps the rule itself and its own audit event.
 */
@Injectable()
export class SignInRuleRepository extends TenantRepository {
  constructor(
    prisma: PrismaService,
    connections: TenantConnectionManager,
    private readonly identity: IdentitySignInService,
  ) {
    super(prisma, connections);
  }

  /** This school's Identity client, or undefined when the school does not sign in with Munaxa. */
  target(): Promise<SignInRuleTarget | undefined> {
    return this.run(async (tx, tenantId) => {
      const tenant = await tx.tenant.findUnique({
        where: { id: tenantId },
        select: { slug: true, identityOrganisation: true },
      });
      if (!tenant || !this.identity.offers(tenant.slug, tenant.identityOrganisation))
        return undefined;
      return { school: tenant.slug, organisation: tenant.identityOrganisation };
    });
  }

  /** The target for a change: only from a recent sign-in, never a long-lived session. */
  changeTarget(callerId: string): Promise<SignInRuleTarget> {
    return this.run(async (tx, tenantId) => {
      const caller = await tx.user.findFirst({
        where: { id: callerId, tenantId, deletedAt: null },
        select: { lastLoginAt: true },
      });
      if (!caller?.lastLoginAt || Date.now() - caller.lastLoginAt.getTime() > RECENT_SIGN_IN_MS) {
        throw new ForbiddenException(SIGN_IN_AGAIN_FOR_RULE);
      }
      const tenant = await tx.tenant.findUnique({
        where: { id: tenantId },
        select: { slug: true, identityOrganisation: true },
      });
      if (!tenant || !this.identity.offers(tenant.slug, tenant.identityOrganisation)) {
        throw new BadRequestException('This school does not sign in with Munaxa');
      }
      return { school: tenant.slug, organisation: tenant.identityOrganisation };
    });
  }

  /** School's own audit line for a change Identity accepted. */
  recordChange(rule: PasswordRule): Promise<void> {
    return this.run(async (tx, tenantId) => {
      await this.writeAudit(tx, tenantId, {
        action: 'school.sign_in_rule.change',
        entityType: 'Tenant',
        entityId: tenantId,
        metadata: { passwordRule: rule },
      });
    });
  }
}
