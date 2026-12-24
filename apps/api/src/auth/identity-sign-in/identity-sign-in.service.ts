import { randomBytes } from 'node:crypto';
import { Injectable, Logger, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../../prisma/prisma.service';
import { withPlatform } from '../../prisma/tenant.helpers';
import { staffPasswordSignIn, type StaffPasswordSignIn } from '../services/staff-password-sign-in';
import { handoffKey } from './identity-app-handoff';
import { signInRuleFrom, type PasswordRule, type SignInRule } from './sign-in-rule';
import { appRedirectUris } from '../../config/env.validation';
import {
  ANY_ORGANISATION,
  accountsEndpoint,
  passkeysPage,
  setupCodeEndpoint,
  signInRuleEndpoint,
  organisationsEndpoint,
  beginSignIn,
  deploymentClientFor,
  identityClientSecrets,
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

/** RFC 8693, as Identity's token endpoint takes it (Identity ADR-0013). */
const TOKEN_EXCHANGE_GRANT = 'urn:ietf:params:oauth:grant-type:token-exchange';
const ACCESS_TOKEN_TYPE = 'urn:ietf:params:oauth:token-type:access_token';
const ID_TOKEN_TYPE = 'urn:ietf:params:oauth:token-type:id_token';
/** Identity's access token: a compact JWS, bounded before it goes anywhere. */
const COMPACT_JWT = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
const APP_TOKEN_MAX = 8_192;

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
  /**
   * IDENTITY_APP_REDIRECT_URI: where the mobile apps' sign-ins return (teacher app first, then the
   * driver app…). Empty: apps cannot start one.
   */
  readonly appRedirectUris: readonly string[];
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
    this.appRedirectUris = this.enabled ? appRedirectUris(appRedirect) : [];
    this.appHandoffKey =
      this.appRedirectUris.length > 0 && sealingSecret ? handoffKey(sealingSecret) : null;
    if (this.appRedirectUris.length > 0 && config.get('IDENTITY_APP_TEST_SCHEMES') === 'allowed') {
      this.logger.warn('IDENTITY_APP_TEST_SCHEMES=allowed: app scheme returns on (Testing only)');
    }
    // The environment was validated at boot (config/env.validation.ts); parsing again is cheap.
    const parsed = this.enabled
      ? parseIdentityClients(
          config.get<string>('IDENTITY_SIGN_IN_CLIENTS') ?? '',
          identityClientSecrets(
            config.get<string>('IDENTITY_SIGN_IN_CLIENT_SECRETS'),
            config.get<string>('IDENTITY_SIGN_IN_CLIENT_SECRETS_CLOUD'),
          ),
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

  /**
   * Whether people may sign in with Munaxa without typing a school code: the deployment's client
   * serves the schools (Identity signs them in to their own organisation), or this deployment has
   * exactly one school's own client. Deployment-wide, like `enabled`: it says nothing about which
   * school codes exist.
   */
  get schoolCodeOptional(): boolean {
    return this.enabled && (this.deployment !== null || this.clients.length === 1);
  }

  /** Whether a mobile app may start a sign-in here. */
  get appsEnabled(): boolean {
    return this.appRedirectUris.length > 0 && this.appHandoffKey !== null;
  }

  /**
   * `school`: the school code, or empty for a sign-in without one (`schoolCodeOptional`).
   * `app`: a mobile app's PKCE challenge, already checked by the caller.
   * `options.appReturn`: which of the app return addresses (index into `appRedirectUris`) the
   * sign-in goes back to; 0 (the first) when not given.
   */
  async start(
    school: string,
    app?: string,
    options: {
      readonly mfa?: boolean;
      readonly appReturn?: number;
      readonly loginHint?: string;
      readonly language?: 'en' | 'ar';
    } = {},
  ): Promise<{ url: string; pending: PendingSignIn } | null> {
    const client = school.trim() === '' ? this.withoutCode() : await this.resolve(school);
    if (client === undefined) return null;
    if (app !== undefined && !this.appsEnabled) return null;
    const appReturn = options.appReturn ?? 0;
    if (app !== undefined && this.appRedirectUris[appReturn] === undefined) return null;
    const started = beginSignIn(this.issuer, this.redirectUri, client, options);
    if (app === undefined) return started;
    return {
      ...started,
      pending: { ...started.pending, app, ...(appReturn > 0 ? { appReturn } : {}) },
    };
  }

  /** The index of `address` among the app return addresses, or null when it is not one of them. */
  appReturnIndex(address: unknown): number | null {
    if (typeof address !== 'string') return null;
    const index = this.appRedirectUris.indexOf(address);
    return index < 0 ? null : index;
  }

  /** The app return address at `index`, or null when there is none. */
  appRedirectUri(index = 0): string | null {
    return this.appRedirectUris[index] ?? null;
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
      // Company sign-in with the typed address (Identity ADR-0014): the company does not use
      // Microsoft or Google with Munaxa, or the person came back still signed out.
      if (
        query.error === 'access_denied' &&
        query.error_description === 'company_sign_in_not_offered'
      ) {
        return { ok: false, reason: 'COMPANY_NOT_OFFERED' };
      }
      if (query.error === 'access_denied' && query.error_description === 'company_sign_in_failed') {
        return { ok: false, reason: 'COMPANY_FAILED' };
      }
      // Started without a school code and refused: the person belongs to no school Identity signs
      // in for this deployment. Say so, rather than "try again".
      if (query.error === 'access_denied' && pending.school === '') {
        return { ok: false, reason: 'NO_SCHOOL' };
      }
      return { ok: false, reason: 'PROVIDER_ERROR' };
    }
    if (typeof query.code !== 'string' || query.code === '' || query.code.length > 512) {
      return { ok: false, reason: 'NO_CODE' };
    }
    // An empty school is a sign-in started without a code through the deployment's client; a
    // single school's own client records its school, so it resolves as any other.
    const client =
      pending.school === '' ? this.anySchoolClient() : await this.resolve(pending.school);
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
    return this.finish(idToken, client, pending.nonce);
  }

  /**
   * Whether the staff apps may sign in on their own screen (Identity ADR-0012/0013): School can
   * exchange their sign-in without a school code, through the deployment's client or this
   * deployment's one school's client.
   */
  get appSignInEnabled(): boolean {
    return this.withoutCode() !== undefined;
  }

  /**
   * A staff app signed in on its own screen with Munaxa Identity (email, password, two-step code)
   * and holds Identity's access token for that sign-in. School exchanges it, once, for the id
   * token its browser callback gets (Identity ADR-0013, RFC 8693, with this deployment's client
   * secret), and verifies that exactly as at the callback: same issuer, audience, nonce (fresh,
   * School's own), checked address and organisation. Identity ends the app's own session as it
   * answers, so the app keeps School's session only. The token is never logged or stored.
   */
  async exchangeAppSignIn(accessToken: unknown): Promise<IdentityCompletion> {
    if (
      typeof accessToken !== 'string' ||
      accessToken.length > APP_TOKEN_MAX ||
      !COMPACT_JWT.test(accessToken)
    ) {
      return { ok: false, reason: 'NO_TOKEN' };
    }
    const client = this.withoutCode();
    if (client === undefined) return { ok: false, reason: 'NOT_OFFERED' };
    const nonce = randomBytes(32).toString('base64url');
    let idToken: unknown;
    try {
      const response = await fetch(tokenEndpoint(this.issuer), {
        method: 'POST',
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          accept: 'application/json',
          authorization: `Basic ${Buffer.from(
            `${encodeURIComponent(client.clientId)}:${encodeURIComponent(client.secret)}`,
          ).toString('base64')}`,
        },
        body: new URLSearchParams({
          grant_type: TOKEN_EXCHANGE_GRANT,
          subject_token: accessToken,
          subject_token_type: ACCESS_TOKEN_TYPE,
          requested_token_type: ID_TOKEN_TYPE,
          nonce,
        }).toString(),
        redirect: 'error',
        signal: AbortSignal.timeout(TOKEN_TIMEOUT_MS),
      });
      if (!response.ok) {
        const body = (await response.json().catch(() => ({}))) as { error?: unknown };
        const error = typeof body.error === 'string' ? body.error.slice(0, 64) : 'unknown';
        this.logger.warn(`Identity token exchange refused: ${response.status} ${error}`);
        return { ok: false, reason: response.status >= 500 ? 'UNAVAILABLE' : 'TOKEN_REFUSED' };
      }
      const body = (await response.json()) as { id_token?: unknown; issued_token_type?: unknown };
      if (body.issued_token_type !== ID_TOKEN_TYPE) return { ok: false, reason: 'NO_ID_TOKEN' };
      idToken = body.id_token;
    } catch (error) {
      this.logger.warn(`Identity token endpoint unreachable: ${(error as Error).name}`);
      return { ok: false, reason: 'UNAVAILABLE' };
    }
    if (typeof idToken !== 'string') return { ok: false, reason: 'NO_ID_TOKEN' };
    return this.finish(idToken, client, nonce);
  }

  /** The id token, verified, and the school it signs the person in to. */
  private async finish(
    idToken: string,
    client: IdentityClient,
    nonce: string,
  ): Promise<IdentityCompletion> {
    const checked = verifyIdToken(idToken, {
      issuer: this.issuer,
      client,
      nonce,
      keys: this.keys,
    });
    if (!checked.ok) {
      this.logger.warn(`Identity id token refused: ${checked.reason}`);
      return { ok: false, reason: checked.reason };
    }
    if (client.organisation === ANY_ORGANISATION) {
      const school =
        checked.organisation === undefined ? undefined : await this.schoolOf(checked.organisation);
      if (school === undefined) {
        this.logger.warn('Identity signed in to an organisation that is no active school here');
        return { ok: false, reason: 'NO_SCHOOL' };
      }
      return { ok: true, claims: checked.claims, school };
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
   * Add a staff member with no email at Identity, by the employee number they sign in with
   * (Identity ADR-0015, `POST /api/auth/oidc/accounts` with `employeeNumber` and no `email`).
   * `added` carries Identity's subject, which School stores so the person's sign-in finds them.
   * Never throws.
   */
  async addStaffWithoutEmail(
    school: string,
    organisation: string | null,
    employeeNumber: string,
  ): Promise<
    | { readonly result: 'added'; readonly sub: string }
    | { readonly result: StaffInvitation | 'number-taken' }
  > {
    const answer = await this.clientPost(school, organisation, accountsEndpoint(this.issuer), {
      employeeNumber,
    });
    if (answer === undefined) return { result: 'unavailable' };
    const { status, body } = answer;
    if (status < 300 && body['result'] === 'without-email' && typeof body['sub'] === 'string') {
      return { result: 'added', sub: body['sub'] };
    }
    const error = typeof body['error'] === 'string' ? body['error'].slice(0, 64) : 'unknown';
    this.logger.warn(`Identity account without email refused: ${status} ${error}`);
    if (status === 409 && error === 'employee_number_taken') return { result: 'number-taken' };
    if (status === 429) return { result: 'recently' };
    if (status === 400 || status === 409) return { result: 'refused' };
    return { result: 'unavailable' };
  }

  /**
   * A one-time setup code for a staff member with no email, for their administrator to hand over
   * (Identity `POST /api/auth/oidc/accounts/setup-code`). The code is returned once and never
   * logged or stored here. Never throws.
   */
  async issueSetupCode(
    school: string,
    organisation: string | null,
    sub: string,
    requestedBy?: string,
  ): Promise<
    | {
        readonly ok: true;
        readonly code: string;
        readonly expiresAt: string;
        readonly organisation: string;
        readonly employeeNumber: string;
      }
    | { readonly ok: false; readonly reason: string }
  > {
    const answer = await this.clientPost(school, organisation, setupCodeEndpoint(this.issuer), {
      sub,
      // School's administrator, for Identity's audit event only (security review L-10).
      ...(requestedBy === undefined ? {} : { requested_by: requestedBy }),
    });
    if (answer === undefined) return { ok: false, reason: 'unavailable' };
    const { status, body } = answer;
    const { code, expires_at: expiresAt, organisation: org, employee_number: number } = body;
    if (
      status === 200 &&
      typeof code === 'string' &&
      /^\d{8}$/.test(code) &&
      typeof expiresAt === 'string' &&
      typeof org === 'string' &&
      typeof number === 'string'
    ) {
      return { ok: true, code, expiresAt, organisation: org, employeeNumber: number };
    }
    const error = typeof body['error'] === 'string' ? body['error'].slice(0, 64) : 'unavailable';
    this.logger.warn(`Identity setup code refused: ${status} ${error}`);
    return { ok: false, reason: /^[a-z_]+$/.test(error) ? error : 'unavailable' };
  }

  /** Identity's Passkeys page, or undefined where School does not sign in with Munaxa. */
  passkeysPageUrl(language: 'en' | 'ar'): string | undefined {
    return this.enabled && this.issuer !== '' ? passkeysPage(this.issuer, language) : undefined;
  }

  /**
   * The organisation's passkey rule (Identity ADR-0018, `POST /api/auth/oidc/sign-in-rule`): read
   * it, or set it with [passwordRule]. The rule is the organisation's, so a company with Work and
   * School sees the same one in both. Never throws.
   */
  async signInRule(
    school: string,
    organisation: string | null,
    change?: { readonly passwordRule: PasswordRule; readonly requestedBy: string },
  ): Promise<
    | { readonly ok: true; readonly rule: SignInRule }
    | { readonly ok: false; readonly reason: string }
  > {
    const answer = await this.clientPost(
      school,
      organisation,
      signInRuleEndpoint(this.issuer),
      change === undefined
        ? {}
        : { password_rule: change.passwordRule, requested_by: change.requestedBy },
    );
    if (answer === undefined) return { ok: false, reason: 'unavailable' };
    const rule = answer.status === 200 ? signInRuleFrom(answer.body) : undefined;
    if (rule !== undefined) return { ok: true, rule };
    const error = typeof answer.body['error'] === 'string' ? answer.body['error'].slice(0, 64) : '';
    this.logger.warn(`Identity sign-in rule refused: ${answer.status} ${error}`);
    return { ok: false, reason: /^[a-z_]+$/.test(error) ? error : 'unavailable' };
  }

  /** POST with this school's client credentials; undefined when there is no client or no answer. */
  private async clientPost(
    school: string,
    organisation: string | null,
    url: string,
    payload: Record<string, unknown>,
  ): Promise<{ readonly status: number; readonly body: Record<string, unknown> } | undefined> {
    const client = this.clientFor(school, organisation);
    if (client === undefined) return undefined;
    try {
      const response = await fetch(url, {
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
            ? { ...payload, organisation: client.organisation }
            : payload,
        ),
        redirect: 'error',
        signal: AbortSignal.timeout(TOKEN_TIMEOUT_MS),
      });
      const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
      return { status: response.status, body: body ?? {} };
    } catch (error) {
      this.logger.warn(`Identity unreachable: ${(error as Error).name}`);
      return undefined;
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

  /**
   * Ask Identity to remove a school's organisation once its data is deleted (Identity
   * `POST /api/auth/oidc/organisations/close`, 20 Dec 2026). Identity erases one this client made
   * and only lets go of a customer's organisation other products share. `not-ours` when another
   * client serves it: not School's to remove. Never throws.
   */
  async closeOrganisation(
    key: string,
    deletion: string,
    approval: string,
  ): Promise<
    | { readonly organisation: 'erased' | 'closed' | 'left' | 'gone' }
    | 'not-ours'
    | 'approval-refused'
    | 'refused'
    | 'unavailable'
  > {
    if (!this.servesNewSchools || this.deployment === null) return 'unavailable';
    if (!ORGANISATION_KEY.test(key)) return 'refused';
    try {
      const response = await fetch(`${organisationsEndpoint(this.issuer)}/close`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'application/json',
          authorization: `Basic ${Buffer.from(
            `${encodeURIComponent(this.deployment.clientId)}:${encodeURIComponent(this.deployment.secret)}`,
          ).toString('base64')}`,
        },
        // Control's signed deletion: Identity closes nothing on the client secret alone (M-1).
        body: JSON.stringify({ organisation: key, deletion, approval }),
        redirect: 'error',
        signal: AbortSignal.timeout(TOKEN_TIMEOUT_MS),
      });
      const body = (await response.json().catch(() => ({}))) as {
        error?: unknown;
        result?: unknown;
      };
      if (response.ok) {
        const result = body.result;
        return {
          organisation:
            result === 'erased' || result === 'closed' || result === 'left' ? result : 'gone',
        };
      }
      const error = typeof body.error === 'string' ? body.error.slice(0, 64) : 'unknown';
      this.logger.warn(`Identity organisation close refused: ${response.status} ${error}`);
      if (error === 'organisation_not_served') return 'not-ours';
      if (error === 'approval_refused') return 'approval-refused';
      if (response.status === 400 || response.status === 403) return 'refused';
      return 'unavailable';
    } catch (error) {
      this.logger.warn(`Identity organisations endpoint unreachable: ${(error as Error).name}`);
      return 'unavailable';
    }
  }

  /** The client for a sign-in with no school code, or undefined when a code is needed. */
  private withoutCode(): IdentityClient | undefined {
    if (!this.enabled) return undefined;
    if (this.deployment !== null) return this.anySchoolClient();
    return this.clients.length === 1 ? this.clients[0] : undefined;
  }

  /**
   * The deployment's client for whichever school Identity signs the person in to: no organisation
   * on the request (Identity uses the person's own) and any served one accepted in the id token,
   * which `schoolOf` then has to find.
   */
  private anySchoolClient(): IdentityClient | undefined {
    if (!this.enabled || this.deployment === null) return undefined;
    return {
      school: '',
      clientId: this.deployment.clientId,
      organisation: ANY_ORGANISATION,
      secret: this.deployment.secret,
    };
  }

  /**
   * The active school this deployment's client serves for an Identity organisation, or undefined.
   * A school with its own configured client is not served by the deployment's client (and Identity
   * would not have signed anybody in to it through that client either), so it is refused here too.
   */
  private async schoolOf(organisation: string): Promise<string | undefined> {
    if (this.prisma === undefined || this.deployment === null) return undefined;
    const prisma = this.prisma;
    // Before anybody is signed in: the one row, in the platform context (as the sign-in itself).
    const tenant = await withPlatform(prisma, (tx) =>
      tx.tenant.findUnique({
        where: { identityOrganisation: organisation },
        select: { slug: true, status: true, identityOrganisation: true },
      }),
    );
    if (tenant === null || tenant.status !== 'ACTIVE') return undefined;
    const client = this.clientFor(tenant.slug, tenant.identityOrganisation);
    if (
      client === undefined ||
      client.clientId !== this.deployment.clientId ||
      client.organisation !== organisation
    ) {
      return undefined;
    }
    return tenant.slug;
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
