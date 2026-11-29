import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { staffPasswordSignIn, type StaffPasswordSignIn } from '../services/staff-password-sign-in';
import { handoffKey } from './identity-app-handoff';
import {
  accountsEndpoint,
  beginSignIn,
  parseIdentityClients,
  parseIdentityKeys,
  sameValue,
  tokenEndpoint,
  verifyIdToken,
  type IdentityClaims,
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
  private readonly keys: readonly IdentityKey[];
  readonly enabled: boolean;
  /** STAFF_PASSWORD_SIGN_IN, resolved: whether the sign-in page shows the password form. */
  readonly staffPasswords: StaffPasswordSignIn;
  /** IDENTITY_APP_REDIRECT_URI: where a mobile app's sign-in returns. Unset: apps cannot start one. */
  readonly appRedirectUri: string | null;
  /** Seals the hand-off to a mobile app (identity-app-handoff.ts). */
  readonly appHandoffKey: Buffer | null;

  constructor(config: ConfigService) {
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
    this.clients = this.enabled
      ? parseIdentityClients(
          config.get<string>('IDENTITY_SIGN_IN_CLIENTS') ?? '',
          config.get<string>('IDENTITY_SIGN_IN_CLIENT_SECRETS') ?? '',
        ).clients
      : [];
    this.keys = this.enabled
      ? parseIdentityKeys(config.get<string>('IDENTITY_PUBLIC_KEYS') ?? '')
      : [];
  }

  /** Whether this school signs in through Identity. */
  offers(school: string): boolean {
    return this.clientFor(school) !== undefined;
  }

  /** Whether a mobile app may start a sign-in here. */
  get appsEnabled(): boolean {
    return this.appRedirectUri !== null && this.appHandoffKey !== null;
  }

  /** `app`: a mobile app's PKCE challenge, already checked by the caller. */
  start(
    school: string,
    app?: string,
    options: { readonly mfa?: boolean } = {},
  ): { url: string; pending: PendingSignIn } | null {
    const client = this.clientFor(school);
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
    const client = this.clientFor(pending.school);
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
  async inviteStaff(school: string, email: string): Promise<StaffInvitation> {
    const client = this.clientFor(school);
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
        body: JSON.stringify({ email }),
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

  private clientFor(school: string): IdentityClient | undefined {
    if (!this.enabled) return undefined;
    const slug = school.trim().toLowerCase();
    return this.clients.find((client) => client.school === slug);
  }
}
