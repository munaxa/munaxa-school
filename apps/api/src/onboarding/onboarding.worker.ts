import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma } from '@prisma/client';
import {
  IdentitySignInService,
  type StaffInvitation,
} from '../auth/identity-sign-in/identity-sign-in.service';
import { ORGANISATION_KEY } from '../auth/identity-sign-in/identity-sign-in';
import { provisionSchool, SchoolCodeTakenError } from '../ops/provision-school';
import { PrismaService } from '../prisma/prisma.service';
import { withPlatform } from '../prisma/tenant.helpers';

/**
 * Carries out Munaxa Control's "New school" for this deployment (walkthrough H-1, 29 Nov 2026).
 *
 * Every 30 seconds it asks Control, with the deployment's existing credential (CONTROL_PLANE_TOKEN),
 * which new schools it has been asked to make, and for each one:
 *
 *   1. asks Identity for the school's own organisation, with the deployment's Identity client
 *      (`created`, or `exists` when this client already serves it: a retry);
 *   2. creates the school with that organisation, its roles and its principal (SchoolAdmin, no
 *      School password: staff sign in with Munaxa), exactly as `school:provision` does;
 *   3. asks Identity to invite the principal into that organisation (an email with a link to choose
 *      a password, which also checks the address);
 *   4. tells Control the school's tenant id, so Control links it to the customer and starts the plan.
 *
 * Each step is safe to repeat, so a crash halfway is carried out again on the next pass. A school
 * code that belongs to another school, or an organisation Identity will not give, is reported as a
 * short failure code for the operator; nothing else is ever sent to Control. Off unless
 * SCHOOL_ONBOARDING=enabled. No address or secret is logged.
 */

interface Request {
  readonly id: string;
  readonly tenant: { readonly slug: string; readonly name: string };
  readonly organisation: string;
  /**
   * Munaxa Control's signed approval to serve the customer's existing organisation (Identity
   * ADR-0011), when the operator added the school to it. Passed to Identity as it is.
   */
  readonly approval?: string;
  readonly administrator: {
    readonly email: string | null;
    readonly firstName: string | null;
    readonly lastName: string | null;
  };
}

type Report =
  | { readonly outcome: 'done'; readonly tenantId: string; readonly invitation: StaffInvitation }
  | { readonly outcome: 'failed'; readonly reason: string };

const TICK_MS = 30_000;
const TIMEOUT_MS = 8_000;
/** An invitation Identity could not send is tried again this many passes before it is reported. */
const INVITATION_ATTEMPTS = 5;
const SLUG = /^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

@Injectable()
export class OnboardingWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(OnboardingWorker.name);
  private timer: NodeJS.Timeout | null = null;
  private running = false;
  private readonly enabled: boolean;
  private readonly control: { url: string; token: string };
  private readonly invitationTries = new Map<string, number>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly identity: IdentitySignInService,
    config: ConfigService,
  ) {
    this.enabled =
      config.get<string>('SCHOOL_ONBOARDING') === 'enabled' &&
      config.get<string>('LICENSING_MODE') === 'CONTROL_PLANE';
    this.control = {
      url: (config.get<string>('CONTROL_PLANE_URL') ?? '').replace(/\/+$/, ''),
      token: config.get<string>('CONTROL_PLANE_TOKEN') ?? '',
    };
  }

  onModuleInit(): void {
    if (!this.enabled) return;
    this.timer = setInterval(() => void this.tick(), TICK_MS);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  /** One pass. Public so tests can drive it. Never throws. */
  async tick(): Promise<number> {
    if (!this.enabled || this.running) return 0;
    this.running = true;
    try {
      const requests = await this.pending();
      let done = 0;
      for (const request of requests) {
        const report = await this.carryOut(request);
        if (report === null) continue;
        if (await this.send(request.id, report)) done += 1;
      }
      return done;
    } catch (error) {
      this.logger.warn(`New school pass failed: ${(error as Error).name}`);
      return 0;
    } finally {
      this.running = false;
    }
  }

  /** What to do with one request; `null` to try it again on the next pass. */
  async carryOut(request: Request): Promise<Report | null> {
    const slug = request.tenant.slug;
    const organisation = request.organisation;
    const email = request.administrator.email?.trim().toLowerCase() ?? '';
    const name = request.tenant.name.trim();
    if (
      !SLUG.test(slug) ||
      !ORGANISATION_KEY.test(organisation) ||
      organisation.startsWith('munaxa') ||
      !EMAIL.test(email) ||
      name.length === 0 ||
      name.length > 200
    ) {
      return { outcome: 'failed', reason: 'INVALID_REQUEST' };
    }

    // A school code with its own configured sign-in client would sign in (and invite) in that
    // client's organisation, not the one made here: refused, nothing is made.
    if (this.identity.offers(slug)) {
      return { outcome: 'failed', reason: 'SCHOOL_CLIENT_CONFIGURED' };
    }

    // The school code and the organisation must each be free, or already this request's.
    const existing = await withPlatform(this.prisma, async (tx) => ({
      bySlug: await tx.tenant.findUnique({
        where: { slug },
        select: { id: true, identityOrganisation: true },
      }),
      byOrganisation: await tx.tenant.findUnique({
        where: { identityOrganisation: organisation },
        select: { slug: true },
      }),
    }));
    if (existing.bySlug !== null && existing.bySlug.identityOrganisation !== organisation) {
      return { outcome: 'failed', reason: 'SCHOOL_CODE_TAKEN' };
    }
    if (existing.byOrganisation !== null && existing.byOrganisation.slug !== slug) {
      return { outcome: 'failed', reason: 'ORGANISATION_IN_USE' };
    }

    const approval =
      typeof request.approval === 'string' && request.approval.length <= 4_096
        ? request.approval
        : undefined;
    const made = await this.identity.createOrganisation(organisation, name, approval);
    switch (made) {
      case 'created':
      case 'exists':
        break;
      case 'taken':
        return { outcome: 'failed', reason: 'ORGANISATION_TAKEN' };
      case 'reserved':
        return { outcome: 'failed', reason: 'ORGANISATION_RESERVED' };
      case 'unapproved':
        return { outcome: 'failed', reason: 'APPROVAL_REFUSED' };
      case 'refused':
        return { outcome: 'failed', reason: 'IDENTITY_REFUSED' };
      default:
        return null; // Identity unreachable: next pass.
    }

    let created = false;
    try {
      const lines = await provisionSchool(
        this.prisma,
        {
          slug,
          name,
          adminEmail: email,
          adminFirstName: request.administrator.firstName?.trim() || undefined,
          adminLastName: request.administrator.lastName?.trim() || undefined,
          identityOrganisation: organisation,
        },
        true,
      );
      created = lines.some((line) => line.startsWith('create school'));
    } catch (error) {
      if (error instanceof SchoolCodeTakenError) {
        return { outcome: 'failed', reason: 'SCHOOL_CODE_TAKEN' };
      }
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        return null; // Made by another copy of this service a moment ago: check again next pass.
      }
      throw error;
    }
    const tenant = await withPlatform(this.prisma, async (tx) => {
      const row = await tx.tenant.findUniqueOrThrow({ where: { slug }, select: { id: true } });
      if (!created) return row;
      await tx.auditLog.create({
        data: {
          tenantId: row.id,
          actorUserId: null,
          action: 'platform.school.onboarded',
          entityType: 'Tenant',
          entityId: row.id,
          metadata: { onboardingId: request.id, organisation, source: 'munaxa-control' },
        },
      });
      return row;
    });

    const invitation = await this.identity.inviteStaff(slug, email, organisation);
    if (invitation === 'unavailable') {
      const tries = (this.invitationTries.get(request.id) ?? 0) + 1;
      this.invitationTries.set(request.id, tries);
      if (tries < INVITATION_ATTEMPTS) return null;
    }
    this.invitationTries.delete(request.id);
    return { outcome: 'done', tenantId: tenant.id, invitation };
  }

  private async pending(): Promise<Request[]> {
    const response = await fetch(`${this.control.url}/api/v1/products/school/onboardings`, {
      headers: { authorization: `Bearer ${this.control.token}`, accept: 'application/json' },
      redirect: 'error',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) {
      this.logger.warn(`Control refused the new school list: ${response.status}`);
      return [];
    }
    const body = (await response.json()) as { items?: unknown };
    return Array.isArray(body.items) ? (body.items as Request[]).filter(isRequest) : [];
  }

  private async send(id: string, report: Report): Promise<boolean> {
    try {
      const response = await fetch(
        `${this.control.url}/api/v1/products/school/onboardings/${encodeURIComponent(id)}`,
        {
          method: 'POST',
          headers: {
            authorization: `Bearer ${this.control.token}`,
            'content-type': 'application/json',
            accept: 'application/json',
          },
          body: JSON.stringify(report),
          redirect: 'error',
          signal: AbortSignal.timeout(TIMEOUT_MS),
        },
      );
      if (!response.ok) this.logger.warn(`Control refused a new school report: ${response.status}`);
      else
        this.logger.log(
          `New school ${report.outcome}${report.outcome === 'failed' ? ` ${report.reason}` : ''}`,
        );
      return response.ok;
    } catch (error) {
      this.logger.warn(`Control unreachable for a new school report: ${(error as Error).name}`);
      return false;
    }
  }
}

const isRequest = (value: unknown): value is Request => {
  const v = value as Partial<Request> | null;
  return (
    typeof v?.id === 'string' &&
    /^[0-9a-f-]{36}$/i.test(v.id) &&
    typeof v.tenant?.slug === 'string' &&
    typeof v.tenant.name === 'string' &&
    typeof v.organisation === 'string' &&
    typeof v.administrator === 'object' &&
    v.administrator !== null
  );
};
