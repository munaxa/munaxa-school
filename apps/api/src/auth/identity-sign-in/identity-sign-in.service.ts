import { Injectable, Logger, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../../prisma/prisma.service';
import { withPlatform } from '../../prisma/tenant.helpers';
import { staffPasswordSignIn, type StaffPasswordSignIn } from '../services/staff-password-sign-in';
import { handoffKey } from './identity-app-handoff';
import {
  accountsEndpoint,
  organisationsEndpoint,
  beginSignIn,
  deploymentClientFor,
  ORGANISATION_KEY,
  parseIdentityClients,
  parseIdentityKeys,
  sameValue,
  tokenEndpoint,
  verifyIdToken,
  type IdentityClaims,
  type DeploymentClient,
  type IdentityClient,
  type IdentityKey,
  type PendingSignIn,
} from './identity-sign-in';

export type IdentityCompletion =
  | { readonly ok: true; readonly claims: IdentityClaims; readonly school: string }
  | { readonly ok: false; readonly reason: string };

/**
 * What Identity did when School asked it to invite a staff member (POST /api/auth/oidc/accounts).
 * `invited`/`reinvited`: an email with a "choose your password" link went out. `exists`: they
 * already have a Munaxa account. `company-sign-in`: they sign in with Microsoft or Google.
 * `disabled`: their Munaxa account is disabled. `unavailable`: not sent (Identity unreachable,
 * invitations off there, or the email did not leave); the admin can send it again later.
 */
/**
 * What Identity did with an invitation. `recently`: one was sent for this address in the last few
 * minutes (Identity's 429). `refused`: Identity did not accept the address (400, or a 409 for a
 * domain another organisation signs in with). `unavailable`: anything else, worth trying later.
 */
export type StaffInvitation =
  | 'invited'
  | 'reinvited'
  | 'exists'
  | 'company-sign-in'
  | 'disabled'
  | 'recently'
  | 'refused'
  | 'unavailable';

const INVITATION_RESULTS = new Set<string>([
  'invited',
  'reinvited',
  'exists',
  'company-sign-in',
  'disabled',
]);

/** How long the token endpoint may take before the sign-in fails closed. */
const TOKEN_TIMEOUT_MS = 10_000;

/**
 * The protocol half of signing in with Munaxa Identity: where to send the browser, and turning
 * the code Identity sends back into verified claims. The School half (which user that is) is
 * AuthService.signInWithIdentity. See identity-sign-in.ts.
 */
@Injectable()
export class IdentitySignInService {
  private readonly logger = new Logger(IdentitySignInService.name);
  private readonly issuer: string;
  private readonly redirectUri: string;
  private readonly clients: readonly IdentityClient[];
  /** The deployment's own client (IDENTITY_SIGN_IN_DEPLOYMENT_CLIENT), or null. */
  private readonly deployment: DeploymentClient | null;
  private readonly keys: readonly IdentityKey[];
  readonly enabled: boolean;
  /** STAFF_PASSWORD_SIGN_IN, resolved: whether the sign-in page shows the password form. */
  readonly staffPasswords: StaffPasswordSignIn;
  /** IDENTITY_APP_REDIRECT_URI: where a mobile app's sign-in returns. Unset: apps cannot start one. */
  readonly appRedirectUri: string | null;
  /** Seals the hand-off to a mobile app (identity-app-handoff.ts). */
  readonly appHandoffKey: Buffer | null;

  constructor(
    config: ConfigService,
    @Optional() private readonly prisma?: PrismaService,
  ) {
    this.enabled = config.get<string>('IDENTITY_SIGN_IN') === 'enabled';
    this.staffPasswords = staffPasswordSignIn(config.get<string>('STAFF_PASSWORD_SIGN_IN'));
    this.issuer = config.get<string>('IDENTITY_ISSUER') ?? '';
    this.redirectUri = config.get<string>('IDENTITY_SIGN_IN_REDIRECT_URI') ?? '';
    const appRedirect = config.get<string>('IDENTITY_APP_REDIRECT_URI');
    const sealingSecret = config.get<string>('JWT_REFRESH_SECRET');
    this.appRedirectUri = this.enabled && appRedirect ? appRedirect : null;
    this.appHandoffKey =
      this.appRedirectUri !== null && sealingSecret ? handoffKey(sealingSecret) : null;
    // The environment was validated at boot (config/env.validation.ts); parsing again is cheap.
    const parsed = this.enabled
      ? parseIdentityClients(
          config.get<string>('IDENTITY_SIGN_IN_CLIENTS') ?? '',
          config.get<string>('IDENTITY_SIGN_IN_CLIENT_SECRETS') ?? '',
          config.get<string>('IDENTITY_SIGN_IN_DEPLOYMENT_CLIENT') ?? '',
        )
      : { clients: [], deployment: null };
    this.clients = parsed.clients;
    this.deployment = parsed.deployment;
    this.keys = this.enabled
      ? parseIdentityKeys(config.get<string>('IDENTITY_PUBLIC_KEYS') ?? '')
      : [];
  }

  /**
   * Whether this school signs in through Identity: it has its own client in configuration, or the
   * deployment's client serves its organisation (`Tenant.identityOrganisation`, given by the caller
   * who already read the school).
   */
  offers(school: string, organisation?: string | null): boolean {
    return this.clientFor(school, organisation) !== undefined;
  }

  /** Whether the deployment's own client is configured (new schools need it). */
  get servesNewSchools(): boolean {
    return this.enabled && this.deployment !== null;
  }

  /** Whether a mobile app may start a sign-in here. */
  get appsEnabled(): boolean {
    return this.appRedirectUri !== null && this.appHandoffKey !== null;
  }

  /** `app`: a mobile app's PKCE challenge, already checked by the caller. */
  async start(
    school: string,
    app?: string,
    options: { readonly mfa?: boolean } = {},
  ): Promise<{ url: string; pending: PendingSignIn } | null> {
    const client = await this.resolve(school);
    if (client === undefined) return null;
    if (app !== undefined && !this.appsEnabled) return null;
    const started = beginSignIn(this.issuer, this.redirectUri, client, options);
    return app === undefined ? started : { ...started, pending: { ...started.pending, app } };
  }

  async complete(
    pending: PendingSignIn | null,
    query: {
      readonly code?: unknown;
      readonly state?: unknown;
      readonly error?: unknown;
      readonly error_description?: unknown;
    },
  ): Promise<IdentityCompletion> {
    if (pending === null) return { ok: false, reason: 'NO_BINDING' };
    if (typeof query.state !== 'string' || !sameValue(query.state, pending.state)) {
      return { ok: false, reason: 'STATE' };
    }
    if (query.error !== undefined) {
      // Identity could not get a second factor from this person (it tries once, H-2).
      if (query.error === 'access_denied' && query.error_description === 'mfa_required') {
        return { ok: false, reason: 'MFA_UNAVAILABLE' };
      }
      return { ok: false, reason: 'PROVIDER_ERROR' };
    }
    if (typeof query.code !== 'string' || query.code === '' || query.code.length > 512) {
      return { ok: false, reason: 'NO_CODE' };
    }
    const client = await this.resolve(pending.school);
    if (client === undefined) return { ok: false, reason: 'NOT_OFFERED' };

    let idToken: unknown;
    try {
      const response = await fetch(tokenEndpoint(this.issuer), {
        method: 'POST',
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          accept: 'application/json',
        },
        body: new URLSearchParams({
          grant_type: 'authorization_code',
          code: query.code,
          redirect_uri: this.redirectUri,
          client_id: client.clientId,
          client_secret: client.secret,
          code_verifier: pending.verifier,
        }).toString(),
        redirect: 'error',
        signal: AbortSignal.timeout(TOKEN_TIMEOUT_MS),
      });
      if (!response.ok) {
        // The body is Identity's OAuth error object; its code is safe to log, nothing else is.
        const body = (await response.json().catch(() => ({}))) as { error?: unknown };
        const error = typeof body.error === 'string' ? body.error.slice(0, 64) : 'unknown';
        this.logger.warn(`Identity token endpoint refused: ${response.status} ${error}`);
        return { ok: false, reason: 'TOKEN_REFUSED' };
      }
      idToken = ((await response.json()) as { id_token?: unknown }).id_token;
    } catch (error) {
      this.logger.warn(`Identity token endpoint unreachable: ${(error as Error).name}`);
      return { ok: false, reason: 'UNAVAILABLE' };
    }
    if (typeof idToken !== 'string') return { ok: false, reason: 'NO_ID_TOKEN' };

    const checked = verifyIdToken(idToken, {
      issuer: this.issuer,
      client,
      nonce: pending.nonce,
      keys: this.keys,
    });
    if (!checked.ok) {
      this.logger.warn(`Identity id token refused: ${checked.reason}`);
      return { ok: false, reason: checked.reason };
    }
    return { ok: true, claims: checked.claims, school: client.school };
  }

  /**
   * Ask Identity to create (or re-invite) this school's staff member, with the school's own client
   * credentials: Identity creates accounts only in the organisation the client is bound to. Never
   * throws; the address is never logged.
   */
  async inviteStaff(
    school: string,
    email: string,
    organisation?: string | null,
  ): Promise<StaffInvitation> {
    const client =
      organisation === undefined
        ? await this.resolve(school)
        : this.clientFor(school, organisation);
    if (client === undefined) return 'unavailable';
    try {
      const response = await fetch(accountsEndpoint(this.issuer), {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'application/json',
          authorization: `Basic ${Buffer.from(
            `${encodeURIComponent(client.clientId)}:${encodeURIComponent(client.secret)}`,
          ).toString('base64')}`,
        },
        body: JSON.stringify(
          client.namesOrganisation === true
            ? { email, organisation: client.organisation }
            : { email },
        ),
        redirect: 'error',
        signal: AbortSignal.timeout(TOKEN_TIMEOUT_MS),
      });
      const body = (await response.json().catch(() => ({}))) as {
        result?: unknown;
        error?: unknown;
      };
      if (response.ok && typeof body.result === 'string' && INVITATION_RESULTS.has(body.result)) {
        return body.result as StaffInvitation;
      }
      const error = typeof body.error === 'string' ? body.error.slice(0, 64) : 'unknown';
      this.logger.warn(`Identity account invitation refused: ${response.status} ${error}`);
      if (response.status === 429) return 'recently';
      if (response.status === 400 || (response.status === 409 && error !== 'try_again')) {
        return 'refused';
      }
      return 'unavailable';
    } catch (error) {
      this.logger.warn(`Identity accounts endpoint unreachable: ${(error as Error).name}`);
      return 'unavailable';
    }
  }

  /**
   * Ask Identity for a new school's own organisation, with the deployment's client (Identity
   * `POST /api/auth/oidc/organisations`). `created` or `exists` (this client already serves it);
   * anything else is a short code for Control. Never throws.
   *
   * With `approval` (Munaxa Control's signed approval, Identity ADR-0011) the organisation may be the
   * customer's existing one, which Docs or Work already use: School then serves it too, and the
   * customer stays one organisation. School passes the approval along; it cannot make one.
   */
  async createOrganisation(
    key: string,
    name: string,
    approval?: string,
  ): Promise<
    'created' | 'exists' | 'taken' | 'reserved' | 'unapproved' | 'refused' | 'unavailable'
  > {
    if (!this.servesNewSchools || this.deployment === null) return 'unavailable';
    if (!ORGANISATION_KEY.test(key)) return 'refused';
    try {
      const response = await fetch(organisationsEndpoint(this.issuer), {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'application/json',
          authorization: `Basic ${Buffer.from(
            `${encodeURIComponent(this.deployment.clientId)}:${encodeURIComponent(this.deployment.secret)}`,
          ).toString('base64')}`,
        },
        body: JSON.stringify(approval === undefined ? { key, name } : { key, name, approval }),
        redirect: 'error',
        signal: AbortSignal.timeout(TOKEN_TIMEOUT_MS),
      });
      const body = (await response.json().catch(() => ({}))) as {
        result?: unknown;
        error?: unknown;
      };
      if (response.ok && (body.result === 'created' || body.result === 'exists')) {
        return body.result;
      }
      const error = typeof body.error === 'string' ? body.error.slice(0, 64) : 'unknown';
      this.logger.warn(`Identity organisation refused: ${response.status} ${error}`);
      if (error === 'organisation_taken') return 'taken';
      if (error === 'organisation_reserved') return 'reserved';
      if (error === 'approval_refused') return 'unapproved';
      if (response.status === 400 || response.status === 403) return 'refused';
      return 'unavailable';
    } catch (error) {
      this.logger.warn(`Identity organisations endpoint unreachable: ${(error as Error).name}`);
      return 'unavailable';
    }
  }

  /** The client for a school whose organisation the caller has already read (or none). */
  private clientFor(school: string, organisation?: string | null): IdentityClient | undefined {
    if (!this.enabled) return undefined;
    const slug = school.trim().toLowerCase();
    const own = this.clients.find((client) => client.school === slug);
    if (own !== undefined) return own;
    if (this.deployment === null || organisation === undefined || organisation === null) {
      return undefined;
    }
    return deploymentClientFor(this.deployment, slug, organisation);
  }

  /** The client for a school, reading its organisation from the database when it needs to. */
  private async resolve(school: string): Promise<IdentityClient | undefined> {
    const own = this.clientFor(school);
    if (own !== undefined || this.deployment === null || this.prisma === undefined) return own;
    const slug = school.trim().toLowerCase();
    if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(slug)) return undefined;
    // Before anybody is signed in: the one row, in the platform context (as the sign-in itself).
    const tenant = await withPlatform(this.prisma, (tx) =>
      tx.tenant.findUnique({
        where: { slug },
        select: { status: true, identityOrganisation: true },
      }),
    );
    if (tenant === null || tenant.status !== 'ACTIVE') return undefined;
    return this.clientFor(slug, tenant.identityOrganisation);
  }
}
