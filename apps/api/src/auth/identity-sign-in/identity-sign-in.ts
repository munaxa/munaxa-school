import {
  createHash,
  createPublicKey,
  createVerify,
  randomBytes,
  timingSafeEqual,
} from 'node:crypto';

/**
 * Sign in with Munaxa Identity (munaxa-identity ADR-0008): School as an OpenID Connect relying
 * party of Identity, exactly as it would be of any company directory.
 *
 * School keeps its own users, roles and permissions. Identity only answers "who is this", with
 * its MFA, lockout, session revocation and Microsoft/Google company sign-in; School then signs
 * in the School user of that school with the same verified email, and remembers Identity's
 * subject on first use so a later account with the same address in Identity cannot take it over.
 *
 * Each school (tenant slug) has its own Identity client, bound in Identity to one organisation,
 * so a school only ever receives people from the organisation it is paired with. The id token is
 * also checked here against that organisation.
 *
 *     IDENTITY_SIGN_IN               enabled | disabled (default)
 *     IDENTITY_ISSUER                https://id.example (Identity's MUNAXA_TOKEN_ISSUER)
 *     IDENTITY_SIGN_IN_REDIRECT_URI  https://school.example/api/v1/auth/identity/callback
 *     IDENTITY_SIGN_IN_CLIENTS       school-slug|client-id|organisation   (`;` between)
 *     IDENTITY_SIGN_IN_CLIENT_SECRETS client-id=<32+ base64url characters> (`,` between; a secret)
 *     IDENTITY_PUBLIC_KEYS           [{"kid":"…","publicKey":"-----BEGIN PUBLIC KEY-----…"}]
 *
 * **One client for the whole deployment** (walkthrough H-1, 29 Nov 2026): instead of one client per
 * school in configuration, the deployment's own client (Identity organisation `*`):
 *
 *     IDENTITY_SIGN_IN_DEPLOYMENT_CLIENT  school-nonprod   (its secret in IDENTITY_SIGN_IN_CLIENT_SECRETS)
 *     IDENTITY_SIGN_IN_CLIENT_SECRETS_CLOUD  school-nonprod=<secret>   (optional, a secret)
 *
 * The `_CLOUD` list is read together with IDENTITY_SIGN_IN_CLIENT_SECRETS. It lets a deployment
 * keep the deployment client's secret in a secret of its own (the AWS stack's
 * `<env>/school-cloud-setup-client`), written inside AWS like Docs' and Work's, without rewriting
 * the bundle that holds the per-school clients' secrets.
 *
 * Each school's Identity organisation is then data (`Tenant.identityOrganisation`), written when
 * Munaxa Control's "New school" is carried out (`onboarding/`), so a new school needs no
 * configuration change and no restart. Every request names the school's organisation, and Identity
 * refuses one this client does not serve. A school listed in IDENTITY_SIGN_IN_CLIENTS keeps its own
 * client.
 *
 * **No school code** (owner, 1 Dec 2026): with the deployment's client, a sign-in may name no
 * school. Identity then signs the person in to their own organisation (one this client serves, with
 * the organisation switcher if they are signed in to another) and the id token's `org` says which;
 * School signs them in to the school whose `Tenant.identityOrganisation` that is, and refuses an
 * organisation that is no active school's. A deployment with only one school's own client and no
 * deployment client uses that school. Otherwise the school code is still asked for.
 *
 * Pure: no I/O, so it is shared by the environment check, the service and the tests.
 */

export interface IdentityClient {
  readonly school: string;
  readonly clientId: string;
  readonly organisation: string;
  readonly secret: string;
  /**
   * The deployment's client serving this school's organisation: the organisation is named on every
   * request (`organization` on authorize, `organisation` on an invitation).
   */
  readonly namesOrganisation?: boolean;
}

/**
 * A client's `organisation` when the sign-in names none and Identity signs the person in to their
 * own organisation (the deployment's client with no school code, owner 1 Dec 2026). The id token's
 * `org` then says which, and the caller finds the school by it (`Tenant.identityOrganisation`).
 */
export const ANY_ORGANISATION = '*';

/** The deployment's own client (organisation `*` in Identity), when one is configured. */
export interface DeploymentClient {
  readonly clientId: string;
  readonly secret: string;
}

/** An organisation key Identity creates: 3-64 of a-z, 0-9 and -, no `-` at either end. */
export const ORGANISATION_KEY = /^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$/;

/** The deployment's client for one school whose organisation is stored with the school. */
export const deploymentClientFor = (
  deployment: DeploymentClient,
  school: string,
  organisation: string,
): IdentityClient => ({
  school,
  clientId: deployment.clientId,
  organisation,
  secret: deployment.secret,
  namesOrganisation: true,
});

const SCHOOL = /^[a-z0-9][a-z0-9-]{0,62}$/;
const CLIENT_ID = /^[a-z0-9][a-z0-9-]{2,63}$/;
const ORGANISATION = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
const SECRET = /^[A-Za-z0-9_-]{32,256}$/;

export function parseIdentityClients(
  clients: string,
  secrets: string,
  deploymentClientId = '',
): { clients: IdentityClient[]; deployment: DeploymentClient | null; problems: string[] } {
  const problems: string[] = [];
  const secretOf = new Map<string, string>();
  for (const entry of split(secrets, ',')) {
    const at = entry.indexOf('=');
    const id = at < 0 ? '' : entry.slice(0, at).trim();
    const value = at < 0 ? '' : entry.slice(at + 1).trim();
    if (!CLIENT_ID.test(id) || !SECRET.test(value)) {
      problems.push(
        'IDENTITY_SIGN_IN_CLIENT_SECRETS: every entry is client-id=<32+ base64url characters>',
      );
      continue;
    }
    if (secretOf.has(id)) problems.push(`IDENTITY_SIGN_IN_CLIENT_SECRETS: ${id} is listed twice`);
    secretOf.set(id, value);
  }

  const parsed: IdentityClient[] = [];
  const named = new Set<string>();
  const schools = new Set<string>();
  for (const entry of split(clients, ';')) {
    const [school = '', clientId = '', organisation = ''] = entry.split('|').map((p) => p.trim());
    if (!SCHOOL.test(school) || !CLIENT_ID.test(clientId) || !ORGANISATION.test(organisation)) {
      problems.push('IDENTITY_SIGN_IN_CLIENTS: every entry is school-slug|client-id|organisation');
      continue;
    }
    if (schools.has(school)) {
      problems.push(`IDENTITY_SIGN_IN_CLIENTS: school ${school} is listed twice`);
      continue;
    }
    if (named.has(clientId)) {
      problems.push(`IDENTITY_SIGN_IN_CLIENTS: client ${clientId} is listed twice`);
      continue;
    }
    schools.add(school);
    named.add(clientId);
    const secret = secretOf.get(clientId);
    if (secret === undefined) {
      problems.push(`IDENTITY_SIGN_IN_CLIENT_SECRETS: ${clientId} has no secret`);
      continue;
    }
    parsed.push({ school, clientId, organisation, secret });
  }
  let deployment: DeploymentClient | null = null;
  const deploymentId = deploymentClientId.trim();
  if (deploymentId !== '') {
    const secret = secretOf.get(deploymentId);
    if (!CLIENT_ID.test(deploymentId)) {
      problems.push('IDENTITY_SIGN_IN_DEPLOYMENT_CLIENT: a client id is 3-64 of a-z, 0-9 and -');
    } else if (named.has(deploymentId)) {
      problems.push(
        `IDENTITY_SIGN_IN_DEPLOYMENT_CLIENT: ${deploymentId} is also a school's own client`,
      );
    } else if (secret === undefined) {
      problems.push(`IDENTITY_SIGN_IN_CLIENT_SECRETS: ${deploymentId} has no secret`);
    } else {
      deployment = { clientId: deploymentId, secret };
      named.add(deploymentId);
    }
  }
  for (const id of secretOf.keys()) {
    if (!named.has(id))
      problems.push(`IDENTITY_SIGN_IN_CLIENT_SECRETS: ${id} is not a configured client`);
  }
  return { clients: parsed, deployment, problems };
}

/** Both secret lists as one (`,` between), as {@link parseIdentityClients} reads them. */
export const identityClientSecrets = (
  secrets: string | undefined,
  cloudSecrets: string | undefined,
): string =>
  [secrets ?? '', cloudSecrets ?? '']
    .map((value) => value.trim())
    .filter((value) => value.length > 0)
    .join(',');

const split = (value: string, separator: string): string[] =>
  value
    .split(separator)
    .map((part) => part.trim())
    .filter((part) => part !== '');

export interface IdentityKey {
  readonly kid: string;
  readonly publicKey: string;
}

/** `IDENTITY_PUBLIC_KEYS`, the same shape Work reads as PLATFORM_AUTH_PUBLIC_KEYS. */
export function parseIdentityKeys(raw: string): IdentityKey[] {
  const parsed: unknown = JSON.parse(raw);
  if (!Array.isArray(parsed) || parsed.length === 0) throw new Error('not a non-empty array');
  return parsed.map((entry: unknown) => {
    const e = entry as Record<string, unknown>;
    if (typeof e.kid !== 'string' || typeof e.publicKey !== 'string') {
      throw new Error('each key needs a kid and a publicKey');
    }
    if (/PRIVATE KEY/.test(e.publicKey)) throw new Error('holds a private key');
    createPublicKey(e.publicKey);
    return { kid: e.kid, publicKey: e.publicKey };
  });
}

/** What the browser keeps between the start and the callback (see the binding cookie). */
export interface PendingSignIn {
  readonly state: string;
  readonly nonce: string;
  readonly verifier: string;
  readonly school: string;
  /**
   * Set when a School mobile app started the sign-in: the app's own PKCE challenge (S256), which
   * the app proves with its verifier when it redeems the hand-off (identity-app-handoff.ts).
   */
  readonly app?: string;
  /**
   * Which of the configured app return addresses (`IDENTITY_APP_REDIRECT_URI`) the app asked for,
   * when it is not the first one. Only an index into the configured list, never an address.
   */
  readonly appReturn?: number;
  /**
   * Set when this sign-in asked Identity for two-step verification (`acr_values=mfa`): a School
   * role that needs it signed in without it, so School asked once more. Never asked twice.
   */
  readonly mfa?: true;
}

const token = (): string => randomBytes(32).toString('base64url');

export function beginSignIn(
  issuer: string,
  redirectUri: string,
  client: IdentityClient,
  options: {
    readonly mfa?: boolean;
    /**
     * The work email a staff app's person typed before choosing Microsoft or Google (Identity
     * ADR-0014): Identity sends the browser straight to that company's page.
     */
    readonly loginHint?: string;
    readonly language?: 'en' | 'ar';
  } = {},
): { url: string; pending: PendingSignIn } {
  const pending: PendingSignIn = {
    state: token(),
    nonce: token(),
    verifier: token(),
    school: client.school,
    ...(options.mfa === true ? { mfa: true as const } : {}),
  };
  const url = new URL(`${issuer.replace(/\/+$/, '')}/api/auth/oidc/authorize`);
  url.search = new URLSearchParams({
    response_type: 'code',
    client_id: client.clientId,
    redirect_uri: redirectUri,
    scope: 'openid email profile',
    state: pending.state,
    nonce: pending.nonce,
    code_challenge: createHash('sha256').update(pending.verifier).digest('base64url'),
    code_challenge_method: 'S256',
    // Identity then sets up or asks for the second factor before it answers (munaxa-identity#41).
    ...(options.mfa === true ? { acr_values: 'mfa' } : {}),
    ...(options.loginHint === undefined
      ? {}
      : { login_hint: options.loginHint, sign_in: 'company' }),
    ...(options.language === undefined ? {} : { lang: options.language }),
  }).toString();
  // The deployment's client serves many schools: name this school's organisation (Identity refuses
  // one this client does not serve).
  if (client.namesOrganisation === true) url.searchParams.set('organization', client.organisation);
  return { url: url.toString(), pending };
}

/** A work email as a staff app sends it for company sign-in; anything else is not passed on. */
export const isLoginHint = (value: unknown): value is string =>
  typeof value === 'string' && /^[^\s@<>"&#]{1,200}@[^\s@<>"&#]{1,200}$/.test(value);

export const tokenEndpoint = (issuer: string): string =>
  `${issuer.replace(/\/+$/, '')}/api/auth/oidc/token`;

/** Identity's account invitation endpoint (munaxa-identity `OidcAccountsService`). */
export const accountsEndpoint = (issuer: string): string =>
  `${issuer.replace(/\/+$/, '')}/api/auth/oidc/accounts`;

/** Identity's setup code endpoint for staff with no email (Identity ADR-0015). */
export const setupCodeEndpoint = (issuer: string): string =>
  `${issuer.replace(/\/+$/, '')}/api/auth/oidc/accounts/setup-code`;

/** Identity's passkey rule endpoint for this school's organisation (Identity ADR-0018). */
export const signInRuleEndpoint = (issuer: string): string =>
  `${issuer.replace(/\/+$/, '')}/api/auth/oidc/sign-in-rule`;

/** Identity's own Passkeys page, in the person's language, for School (Identity ADR-0018). */
export const passkeysPage = (issuer: string, language: 'en' | 'ar'): string =>
  `${issuer.replace(/\/+$/, '')}/api/auth/passkeys?lang=${language}&product=school`;

/** Identity's organisation creation endpoint (munaxa-identity `OidcOrganisationsService`). */
export const organisationsEndpoint = (issuer: string): string =>
  `${issuer.replace(/\/+$/, '')}/api/auth/oidc/organisations`;

/** An S256 PKCE challenge: base64url of a SHA-256 digest, 43 characters. */
export const isAppChallenge = (value: unknown): value is string =>
  typeof value === 'string' && /^[A-Za-z0-9_-]{43}$/.test(value);

/** A non-first app return address: 1 to 7 (`MAX_APP_REDIRECT_URIS` is 8). */
export const isAppReturnIndex = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 7;

export function encodePending(pending: PendingSignIn): string {
  return Buffer.from(JSON.stringify(pending), 'utf8').toString('base64url');
}

export function decodePending(raw: string | undefined): PendingSignIn | null {
  if (raw === undefined || raw === '') return null;
  try {
    const value = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')) as Record<
      string,
      unknown
    >;
    const { state, nonce, verifier, school, app, appReturn, mfa } = value;
    if (
      typeof state !== 'string' ||
      typeof nonce !== 'string' ||
      typeof verifier !== 'string' ||
      typeof school !== 'string' ||
      (app !== undefined && !isAppChallenge(app)) ||
      (appReturn !== undefined && !isAppReturnIndex(appReturn)) ||
      (appReturn !== undefined && app === undefined) ||
      (mfa !== undefined && mfa !== true)
    ) {
      return null;
    }
    return {
      state,
      nonce,
      verifier,
      school,
      ...(app === undefined ? {} : { app }),
      ...(appReturn === undefined ? {} : { appReturn }),
      ...(mfa === true ? { mfa: true as const } : {}),
    };
  } catch {
    return null;
  }
}

export const sameValue = (a: string, b: string): boolean => {
  const left = createHash('sha256').update(a).digest();
  const right = createHash('sha256').update(b).digest();
  return timingSafeEqual(left, right) && a.length === b.length;
};

export interface IdentityClaims {
  readonly subject: string;
  /**
   * The verified address, or null for staff with no email who sign in with their employee number
   * (Identity ADR-0015: the token then carries no `email`). Such a person is matched by subject only.
   */
  readonly email: string | null;
  /** Identity says this sign-in used a second factor (`acr: "mfa"`). */
  readonly mfa: boolean;
}

export type IdTokenCheck =
  | {
      readonly ok: true;
      readonly claims: IdentityClaims;
      /** Only for a client whose organisation is {@link ANY_ORGANISATION}: the token's `org`. */
      readonly organisation?: string;
    }
  | { readonly ok: false; readonly reason: string };

/** Clock skew allowed on exp, nbf and iat. */
const SKEW_SECONDS = 60;
/** An id token is redeemed at once; one issued longer ago than this is refused (review L-1). */
const MAX_AGE_SECONDS = 10 * 60;

/**
 * Verifies the id token Identity returned from the token endpoint: ES256 under one of the
 * configured keys, issuer, audience (this school's client), expiry, nonce, a verified email and
 * the organisation the client is bound to.
 */
export function verifyIdToken(
  idToken: string,
  expected: {
    readonly issuer: string;
    readonly client: IdentityClient;
    readonly nonce: string;
    readonly keys: readonly IdentityKey[];
    readonly now?: number;
  },
): IdTokenCheck {
  const parts = idToken.split('.');
  if (parts.length !== 3) return { ok: false, reason: 'MALFORMED' };
  const [encodedHeader = '', encodedBody = '', encodedSignature = ''] = parts;
  let header: Record<string, unknown>;
  let body: Record<string, unknown>;
  try {
    header = JSON.parse(Buffer.from(encodedHeader, 'base64url').toString('utf8')) as Record<
      string,
      unknown
    >;
    body = JSON.parse(Buffer.from(encodedBody, 'base64url').toString('utf8')) as Record<
      string,
      unknown
    >;
  } catch {
    return { ok: false, reason: 'MALFORMED' };
  }
  if (header.alg !== 'ES256') return { ok: false, reason: 'ALGORITHM' };
  const key = expected.keys.find((k) => k.kid === header.kid);
  if (key === undefined) return { ok: false, reason: 'UNKNOWN_KEY' };
  const verifier = createVerify('SHA256');
  verifier.update(`${encodedHeader}.${encodedBody}`);
  let valid = false;
  try {
    valid = verifier.verify(
      { key: createPublicKey(key.publicKey), dsaEncoding: 'ieee-p1363' },
      Buffer.from(encodedSignature, 'base64url'),
    );
  } catch {
    valid = false;
  }
  if (!valid) return { ok: false, reason: 'SIGNATURE' };

  const now = expected.now ?? Math.floor(Date.now() / 1_000);
  const audience = Array.isArray(body.aud) ? body.aud : [body.aud];
  if (body.iss !== expected.issuer) return { ok: false, reason: 'ISSUER' };
  if (!audience.includes(expected.client.clientId)) return { ok: false, reason: 'AUDIENCE' };
  if (audience.length > 1 && body.azp !== expected.client.clientId) {
    return { ok: false, reason: 'AUDIENCE' };
  }
  if (typeof body.exp !== 'number' || body.exp + SKEW_SECONDS < now) {
    return { ok: false, reason: 'EXPIRED' };
  }
  if (typeof body.nbf === 'number' && body.nbf - SKEW_SECONDS > now) {
    return { ok: false, reason: 'NOT_YET_VALID' };
  }
  if (typeof body.iat !== 'number' || body.iat - SKEW_SECONDS > now) {
    return { ok: false, reason: 'NOT_YET_VALID' };
  }
  if (body.iat + MAX_AGE_SECONDS < now) return { ok: false, reason: 'TOO_OLD' };
  if (typeof body.nonce !== 'string' || !sameValue(body.nonce, expected.nonce)) {
    return { ok: false, reason: 'NONCE' };
  }
  const anyOrganisation = expected.client.organisation === ANY_ORGANISATION;
  if (anyOrganisation) {
    // Which organisation Identity signed the person in to: the caller must find it among its own.
    if (typeof body.org !== 'string' || !ORGANISATION_KEY.test(body.org)) {
      return { ok: false, reason: 'ORGANISATION' };
    }
  } else if (body.org !== expected.client.organisation) {
    return { ok: false, reason: 'ORGANISATION' };
  }
  if (typeof body.sub !== 'string' || body.sub === '') return { ok: false, reason: 'SUBJECT' };
  // No `email` at all: an account with no address (Identity ADR-0015), matched by subject only. An
  // address that is present must be one Identity verified.
  const withoutEmail = body.email === undefined && body.email_verified !== true;
  if (
    !withoutEmail &&
    (body.email_verified !== true ||
      typeof body.email !== 'string' ||
      !/^[^@\s]+@[^@\s]+$/.test(body.email))
  ) {
    return { ok: false, reason: 'EMAIL' };
  }
  const claims = {
    subject: body.sub,
    email: typeof body.email === 'string' ? body.email.toLowerCase() : null,
    mfa: body.acr === 'mfa',
  };
  return anyOrganisation ? { ok: true, claims, organisation: body.org } : { ok: true, claims };
}
