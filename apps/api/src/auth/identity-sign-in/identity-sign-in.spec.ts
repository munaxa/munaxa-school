import { createHash, createSign, generateKeyPairSync } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import {
  beginSignIn,
  isLoginHint,
  decodePending,
  encodePending,
  identityClientSecrets,
  parseIdentityClients,
  parseIdentityKeys,
  verifyIdToken,
  type IdentityClient,
} from './identity-sign-in';
import { IdentitySignInService } from './identity-sign-in.service';

const ISSUER = 'https://id.test.munaxa.com';
const REDIRECT = 'https://school.test.munaxa.com/api/v1/auth/identity/callback';
const SECRET = 'a'.repeat(40);
const CLIENT: IdentityClient = {
  school: 'al-noor',
  clientId: 'school-al-noor',
  organisation: 'al-noor',
  secret: SECRET,
};

const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
const PUBLIC_PEM = publicKey.export({ type: 'spki', format: 'pem' }).toString();
const KEYS = [{ kid: 'k1', publicKey: PUBLIC_PEM }];

const b64 = (value: unknown): string => Buffer.from(JSON.stringify(value)).toString('base64url');

function idToken(
  claims: Record<string, unknown>,
  header: Record<string, unknown> = { alg: 'ES256', typ: 'JWT', kid: 'k1' },
  key = privateKey,
): string {
  const now = Math.floor(Date.now() / 1_000);
  const body = {
    iss: ISSUER,
    sub: 'identity-user-1',
    aud: 'school-al-noor',
    exp: now + 300,
    iat: now,
    nbf: now,
    nonce: 'the-nonce',
    email: 'Teacher@AlNoor.example',
    email_verified: true,
    org: 'al-noor',
    ...claims,
  };
  const input = `${b64(header)}.${b64(body)}`;
  const signature = createSign('SHA256')
    .update(input)
    .sign({ key, dsaEncoding: 'ieee-p1363' })
    .toString('base64url');
  return `${input}.${signature}`;
}

const expected = { issuer: ISSUER, client: CLIENT, nonce: 'the-nonce', keys: KEYS };

describe('parseIdentityClients', () => {
  it('pairs each school with its client, organisation and secret', () => {
    expect(
      parseIdentityClients('al-noor|school-al-noor|al-noor', `school-al-noor=${SECRET}`),
    ).toEqual({ clients: [CLIENT], deployment: null, problems: [] });
  });

  it('reports a client with no secret, a secret with no client, and duplicates', () => {
    const { clients, problems } = parseIdentityClients(
      'al-noor|school-al-noor|al-noor;al-noor|school-other|other;x|bad id|org',
      `school-orphan=${SECRET},short=abc`,
    );
    expect(clients).toEqual([]);
    expect(problems).toEqual(
      expect.arrayContaining([
        'IDENTITY_SIGN_IN_CLIENT_SECRETS: school-al-noor has no secret',
        'IDENTITY_SIGN_IN_CLIENTS: school al-noor is listed twice',
        'IDENTITY_SIGN_IN_CLIENTS: every entry is school-slug|client-id|organisation',
        'IDENTITY_SIGN_IN_CLIENT_SECRETS: school-orphan is not a configured client',
        'IDENTITY_SIGN_IN_CLIENT_SECRETS: every entry is client-id=<32+ base64url characters>',
      ]),
    );
  });
});

describe('parseIdentityKeys', () => {
  it('accepts public keys and refuses a private one', () => {
    expect(parseIdentityKeys(JSON.stringify(KEYS))).toEqual(KEYS);
    const pem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
    expect(() => parseIdentityKeys(JSON.stringify([{ kid: 'k', publicKey: pem }]))).toThrow(
      /private key/,
    );
  });
});

describe('beginSignIn', () => {
  it('asks Identity for a code with state, nonce and an S256 PKCE challenge', () => {
    const { url, pending } = beginSignIn(`${ISSUER}/`, REDIRECT, CLIENT);
    const parsed = new URL(url);
    expect(parsed.origin + parsed.pathname).toBe(`${ISSUER}/api/auth/oidc/authorize`);
    expect(Object.fromEntries(parsed.searchParams)).toEqual({
      response_type: 'code',
      client_id: 'school-al-noor',
      redirect_uri: REDIRECT,
      scope: 'openid email profile',
      state: pending.state,
      nonce: pending.nonce,
      code_challenge: createHash('sha256').update(pending.verifier).digest('base64url'),
      code_challenge_method: 'S256',
    });
    expect(new Set([pending.state, pending.nonce, pending.verifier]).size).toBe(3);
    expect(pending.school).toBe('al-noor');
  });

  it('passes the work email a staff app typed, for company sign-in only (Identity ADR-0014)', () => {
    const url = new URL(
      beginSignIn(ISSUER, REDIRECT, CLIENT, { loginHint: 'rania@example.test', language: 'ar' })
        .url,
    );
    expect(url.searchParams.get('login_hint')).toBe('rania@example.test');
    expect(url.searchParams.get('sign_in')).toBe('company');
    expect(url.searchParams.get('lang')).toBe('ar');
    expect(new URL(beginSignIn(ISSUER, REDIRECT, CLIENT).url).searchParams.has('login_hint')).toBe(
      false,
    );
    expect(isLoginHint('rania@example.test')).toBe(true);
    for (const bad of ['', 'no-at', 'a b@example.test', 'x@y&sign_in=z', 'x@y#z', 42, undefined]) {
      expect(isLoginHint(bad)).toBe(false);
    }
  });

  it('asks for two-step verification when told to, and remembers that it did', () => {
    const { url, pending } = beginSignIn(ISSUER, REDIRECT, CLIENT, { mfa: true });
    expect(new URL(url).searchParams.get('acr_values')).toBe('mfa');
    expect(pending.mfa).toBe(true);
    expect(decodePending(encodePending(pending))).toEqual(pending);
    expect(new URL(beginSignIn(ISSUER, REDIRECT, CLIENT).url).searchParams.has('acr_values')).toBe(
      false,
    );
  });

  it('round-trips the pending sign-in through the cookie value and refuses junk', () => {
    const { pending } = beginSignIn(ISSUER, REDIRECT, CLIENT);
    expect(decodePending(encodePending(pending))).toEqual(pending);
    const app = 'a'.repeat(43);
    const driver = { ...pending, app, appReturn: 1 };
    expect(decodePending(encodePending(driver))).toEqual(driver);
    for (const appReturn of [0, 8, 1.5, '1']) {
      expect(decodePending(encodePending({ ...pending, app, appReturn } as never))).toBeNull();
    }
    // An app return address without an app sign-in is not something School writes.
    expect(decodePending(encodePending({ ...pending, appReturn: 1 }))).toBeNull();
    expect(decodePending('not-json')).toBeNull();
    expect(decodePending(undefined)).toBeNull();
  });
});

describe('verifyIdToken', () => {
  it('accepts a token Identity signed for this school, with the email lower-cased', () => {
    expect(verifyIdToken(idToken({}), expected)).toEqual({
      ok: true,
      claims: { subject: 'identity-user-1', email: 'teacher@alnoor.example', mfa: false },
    });
  });

  it('accepts staff with no email, who are matched by subject only (Identity ADR-0015)', () => {
    expect(verifyIdToken(idToken({ email: undefined, email_verified: false }), expected)).toEqual({
      ok: true,
      claims: { subject: 'identity-user-1', email: null, mfa: false },
    });
    // An address that is present must still be verified and well formed.
    expect(
      verifyIdToken(idToken({ email: 'not-an-address', email_verified: true }), expected),
    ).toEqual({
      ok: false,
      reason: 'EMAIL',
    });
    expect(verifyIdToken(idToken({ email: undefined, email_verified: true }), expected)).toEqual({
      ok: false,
      reason: 'EMAIL',
    });
  });

  it('reports a sign-in Identity says used a second factor', () => {
    const checked = verifyIdToken(idToken({ acr: 'mfa' }), expected);
    expect(checked.ok && checked.claims.mfa).toBe(true);
  });

  it.each([
    ['another issuer', { iss: 'https://evil.example' }, 'ISSUER'],
    ['another client', { aud: 'docs-al-noor' }, 'AUDIENCE'],
    ['an expired token', { exp: Math.floor(Date.now() / 1_000) - 3_600 }, 'EXPIRED'],
    ['another nonce', { nonce: 'replayed' }, 'NONCE'],
    ['another organisation', { org: 'other-school' }, 'ORGANISATION'],
    ['an unverified email', { email_verified: false }, 'EMAIL'],
    ['no subject', { sub: '' }, 'SUBJECT'],
    ['a token issued long ago', { iat: Math.floor(Date.now() / 1_000) - 3_600 }, 'TOO_OLD'],
    ['a token without iat', { iat: undefined }, 'NOT_YET_VALID'],
  ])('refuses %s', (_name, claims, reason) => {
    expect(verifyIdToken(idToken(claims), expected)).toEqual({ ok: false, reason });
  });

  it('refuses another algorithm, an unknown key and a forged signature', () => {
    expect(verifyIdToken(idToken({}, { alg: 'HS256', kid: 'k1' }), expected)).toEqual({
      ok: false,
      reason: 'ALGORITHM',
    });
    expect(verifyIdToken(idToken({}, { alg: 'ES256', kid: 'k9' }), expected)).toEqual({
      ok: false,
      reason: 'UNKNOWN_KEY',
    });
    const other = generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey;
    expect(
      verifyIdToken(idToken({}, { alg: 'ES256', typ: 'JWT', kid: 'k1' }, other), expected),
    ).toEqual({ ok: false, reason: 'SIGNATURE' });
    expect(verifyIdToken('a.b', expected)).toEqual({ ok: false, reason: 'MALFORMED' });
  });
});

describe('IdentitySignInService', () => {
  const config = (values: Record<string, string>) =>
    new ConfigService({
      IDENTITY_SIGN_IN: 'enabled',
      IDENTITY_ISSUER: ISSUER,
      IDENTITY_SIGN_IN_REDIRECT_URI: REDIRECT,
      IDENTITY_SIGN_IN_CLIENTS: 'al-noor|school-al-noor|al-noor',
      IDENTITY_SIGN_IN_CLIENT_SECRETS: `school-al-noor=${SECRET}`,
      IDENTITY_PUBLIC_KEYS: JSON.stringify(KEYS),
      ...values,
    });
  const realFetch = global.fetch;
  afterEach(() => {
    global.fetch = realFetch;
  });

  it('offers nothing when switched off, and only configured schools when on', async () => {
    expect(
      new IdentitySignInService(config({ IDENTITY_SIGN_IN: 'disabled' })).offers('al-noor'),
    ).toBe(false);
    const service = new IdentitySignInService(config({}));
    expect(service.offers('AL-NOOR')).toBe(true);
    expect(await service.start('other')).toBeNull();
  });

  it('redeems the code with the verifier and the client secret, then verifies the id token', async () => {
    const service = new IdentitySignInService(config({}));
    const { pending } = (await service.start('al-noor'))!;
    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ id_token: idToken({ nonce: pending.nonce }) }),
    });
    global.fetch = fetchMock;

    const result = await service.complete(pending, { code: 'the-code', state: pending.state });

    expect(result).toEqual({
      ok: true,
      school: 'al-noor',
      claims: { subject: 'identity-user-1', email: 'teacher@alnoor.example', mfa: false },
    });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`${ISSUER}/api/auth/oidc/token`);
    expect(Object.fromEntries(new URLSearchParams(init.body as string))).toEqual({
      grant_type: 'authorization_code',
      code: 'the-code',
      redirect_uri: REDIRECT,
      client_id: 'school-al-noor',
      client_secret: SECRET,
      code_verifier: pending.verifier,
    });
  });

  it('refuses a callback this browser did not start, without calling Identity', async () => {
    const service = new IdentitySignInService(config({}));
    const { pending } = (await service.start('al-noor'))!;
    const fetchMock = jest.fn();
    global.fetch = fetchMock;

    expect(await service.complete(pending, { code: 'c', state: 'attacker-state' })).toEqual({
      ok: false,
      reason: 'STATE',
    });
    expect(await service.complete(null, { code: 'c', state: pending.state })).toEqual({
      ok: false,
      reason: 'NO_BINDING',
    });
    expect(
      await service.complete(pending, { error: 'access_denied', state: pending.state }),
    ).toEqual({ ok: false, reason: 'PROVIDER_ERROR' });
    expect(
      await service.complete(pending, {
        error: 'access_denied',
        error_description: 'mfa_required',
        state: pending.state,
      }),
    ).toEqual({ ok: false, reason: 'MFA_UNAVAILABLE' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('needs no school code when the deployment has only one school', async () => {
    const service = new IdentitySignInService(config({}));
    expect(service.schoolCodeOptional).toBe(true);
    const started = (await service.start(''))!;
    expect(new URL(started.url).searchParams.get('client_id')).toBe('school-al-noor');
    expect(started.pending.school).toBe('al-noor');

    const two = new IdentitySignInService(
      config({
        IDENTITY_SIGN_IN_CLIENTS: 'al-noor|school-al-noor|al-noor;al-amal|school-al-amal|al-amal',
        IDENTITY_SIGN_IN_CLIENT_SECRETS: `school-al-noor=${SECRET},school-al-amal=${SECRET}`,
      }),
    );
    expect(two.schoolCodeOptional).toBe(false);
    expect(await two.start('')).toBeNull();
    expect(
      new IdentitySignInService(config({ IDENTITY_SIGN_IN: 'disabled' })).schoolCodeOptional,
    ).toBe(false);
  });

  it('fails closed when Identity refuses or cannot be reached', async () => {
    const service = new IdentitySignInService(config({}));
    const { pending } = (await service.start('al-noor'))!;
    global.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 400,
      json: () => Promise.resolve({ error: 'invalid_grant' }),
    });
    expect(await service.complete(pending, { code: 'c', state: pending.state })).toEqual({
      ok: false,
      reason: 'TOKEN_REFUSED',
    });
    global.fetch = jest.fn().mockRejectedValue(new Error('down'));
    expect(await service.complete(pending, { code: 'c', state: pending.state })).toEqual({
      ok: false,
      reason: 'UNAVAILABLE',
    });
  });
});

describe('one Identity client for the whole deployment (walkthrough H-1)', () => {
  const DEPLOYMENT_SECRET = 'd'.repeat(40);
  const config = (values: Record<string, string> = {}) =>
    new ConfigService({
      IDENTITY_SIGN_IN: 'enabled',
      IDENTITY_ISSUER: ISSUER,
      IDENTITY_SIGN_IN_REDIRECT_URI: REDIRECT,
      IDENTITY_SIGN_IN_CLIENTS: 'al-noor|school-al-noor|al-noor',
      IDENTITY_SIGN_IN_DEPLOYMENT_CLIENT: 'school-nonprod',
      IDENTITY_SIGN_IN_CLIENT_SECRETS: `school-al-noor=${SECRET},school-nonprod=${DEPLOYMENT_SECRET}`,
      IDENTITY_PUBLIC_KEYS: JSON.stringify(KEYS),
      ...values,
    });
  /** A stand-in for the database: the schools and their organisations. */
  const prismaWith = (
    tenants: Record<string, { status: string; identityOrganisation: string | null }>,
  ) =>
    ({
      $transaction: (fn: (tx: unknown) => Promise<unknown>) =>
        fn({
          $executeRaw: () => Promise.resolve(1),
          tenant: {
            findUnique: ({
              where,
            }: {
              where: { slug?: string; identityOrganisation?: string };
            }) => {
              if (where.slug !== undefined) return Promise.resolve(tenants[where.slug] ?? null);
              const found = Object.entries(tenants).find(
                ([, tenant]) => tenant.identityOrganisation === where.identityOrganisation,
              );
              return Promise.resolve(found === undefined ? null : { slug: found[0], ...found[1] });
            },
          },
        }),
    }) as never;
  const realFetch = global.fetch;
  afterEach(() => {
    global.fetch = realFetch;
  });

  it('joins the cloud secret list to the bundle one', () => {
    expect(identityClientSecrets(`a=${SECRET}`, ` school-nonprod=${DEPLOYMENT_SECRET} `)).toBe(
      `a=${SECRET},school-nonprod=${DEPLOYMENT_SECRET}`,
    );
    expect(identityClientSecrets(undefined, `school-nonprod=${DEPLOYMENT_SECRET}`)).toBe(
      `school-nonprod=${DEPLOYMENT_SECRET}`,
    );
    expect(identityClientSecrets('', undefined)).toBe('');
  });

  it('parses the deployment client and refuses one without a secret or reused as a school client', () => {
    expect(
      parseIdentityClients('', `school-nonprod=${SECRET}`, 'school-nonprod').deployment,
    ).toEqual({ clientId: 'school-nonprod', secret: SECRET });
    expect(parseIdentityClients('', '', 'school-nonprod').problems).toEqual([
      'IDENTITY_SIGN_IN_CLIENT_SECRETS: school-nonprod has no secret',
    ]);
    expect(
      parseIdentityClients(
        'al-noor|school-al-noor|al-noor',
        `school-al-noor=${SECRET}`,
        'school-al-noor',
      ).problems,
    ).toEqual(["IDENTITY_SIGN_IN_DEPLOYMENT_CLIENT: school-al-noor is also a school's own client"]);
  });

  it("names the school's organisation on authorize, read from the school, with no restart", async () => {
    const tenants: Record<string, { status: string; identityOrganisation: string | null }> = {};
    const service = new IdentitySignInService(config(), prismaWith(tenants));
    expect(await service.start('al-amal')).toBeNull();

    // The school is made a moment later (Control's "New school"): the same service offers it.
    tenants['al-amal'] = { status: 'ACTIVE', identityOrganisation: 'al-amal' };
    const started = await service.start('al-amal');
    const url = new URL(started!.url);
    expect(url.searchParams.get('client_id')).toBe('school-nonprod');
    expect(url.searchParams.get('organization')).toBe('al-amal');

    // A school with its own configured client keeps it, without an organisation parameter.
    const own = new URL((await service.start('al-noor'))!.url);
    expect(own.searchParams.get('client_id')).toBe('school-al-noor');
    expect(own.searchParams.has('organization')).toBe(false);

    // Not offered: a school with no organisation, or one that is not active.
    tenants['no-org'] = { status: 'ACTIVE', identityOrganisation: null };
    tenants['closed'] = { status: 'SUSPENDED', identityOrganisation: 'closed' };
    expect(await service.start('no-org')).toBeNull();
    expect(await service.start('closed')).toBeNull();
    expect(service.offers('al-amal', 'al-amal')).toBe(true);
    expect(service.offers('al-amal', null)).toBe(false);
  });

  it("checks the id token against the school's own organisation", async () => {
    const tenants = { 'al-amal': { status: 'ACTIVE', identityOrganisation: 'al-amal' } };
    const service = new IdentitySignInService(config(), prismaWith(tenants));
    const { pending } = (await service.start('al-amal'))!;
    const answer = (org: string) =>
      jest.fn().mockResolvedValue({
        ok: true,
        json: () =>
          Promise.resolve({
            id_token: idToken({ nonce: pending.nonce, aud: 'school-nonprod', org }),
          }),
      });
    global.fetch = answer('al-noor');
    expect(await service.complete(pending, { code: 'c', state: pending.state })).toEqual({
      ok: false,
      reason: 'ORGANISATION',
    });
    global.fetch = answer('al-amal');
    expect(await service.complete(pending, { code: 'c', state: pending.state })).toMatchObject({
      ok: true,
      school: 'al-amal',
    });
  });

  it("signs in without a school code: Identity picks the person's organisation, School its school", async () => {
    const tenants: Record<string, { status: string; identityOrganisation: string | null }> = {
      'al-amal': { status: 'ACTIVE', identityOrganisation: 'al-amal' },
      closed: { status: 'SUSPENDED', identityOrganisation: 'closed' },
      // A school with its own client is never reached through the deployment's client.
      'al-noor': { status: 'ACTIVE', identityOrganisation: 'al-noor' },
    };
    const service = new IdentitySignInService(config(), prismaWith(tenants));
    expect(service.schoolCodeOptional).toBe(true);
    const started = (await service.start(''))!;
    const url = new URL(started.url);
    expect(url.searchParams.get('client_id')).toBe('school-nonprod');
    expect(url.searchParams.has('organization')).toBe(false);
    expect(started.pending.school).toBe('');
    const { pending } = started;

    const answer = (claims: Record<string, unknown>) =>
      jest.fn().mockResolvedValue({
        ok: true,
        json: () =>
          Promise.resolve({
            id_token: idToken({ nonce: pending.nonce, aud: 'school-nonprod', ...claims }),
          }),
      });
    global.fetch = answer({ org: 'al-amal' });
    expect(await service.complete(pending, { code: 'c', state: pending.state })).toEqual({
      ok: true,
      school: 'al-amal',
      claims: { subject: 'identity-user-1', email: 'teacher@alnoor.example', mfa: false },
    });
    const [, init] = (global.fetch as jest.Mock).mock.calls[0] as [string, RequestInit];
    expect(new URLSearchParams(init.body as string).get('client_id')).toBe('school-nonprod');

    for (const org of ['closed', 'al-noor', 'unknown-school']) {
      global.fetch = answer({ org });
      expect(await service.complete(pending, { code: 'c', state: pending.state })).toEqual({
        ok: false,
        reason: 'NO_SCHOOL',
      });
    }
    for (const claims of [{ org: undefined }, { org: 'Not A Key' }, { aud: 'school-al-noor' }]) {
      global.fetch = answer(claims);
      const result = await service.complete(pending, { code: 'c', state: pending.state });
      expect(result.ok).toBe(false);
    }
    // Identity found no school organisation for this person.
    expect(
      await service.complete(pending, { error: 'access_denied', state: pending.state }),
    ).toEqual({ ok: false, reason: 'NO_SCHOOL' });
  });

  it('invites into the named organisation and creates a new school organisation', async () => {
    const service = new IdentitySignInService(config(), prismaWith({}));
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce({ ok: true, json: () => Promise.resolve({ result: 'invited' }) })
      .mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({ result: 'created', organisation: 'al-amal' }),
      })
      .mockResolvedValueOnce({
        ok: false,
        status: 409,
        json: () => Promise.resolve({ error: 'organisation_taken' }),
      })
      .mockResolvedValueOnce({
        ok: false,
        status: 403,
        json: () => Promise.resolve({ error: 'organisation_reserved' }),
      });
    global.fetch = fetchMock;

    expect(await service.inviteStaff('al-amal', 'p@al-amal.example', 'al-amal')).toBe('invited');
    const [inviteUrl, invite] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(inviteUrl).toBe(`${ISSUER}/api/auth/oidc/accounts`);
    expect(JSON.parse(invite.body as string)).toEqual({
      email: 'p@al-amal.example',
      organisation: 'al-amal',
    });
    expect((invite.headers as Record<string, string>).authorization).toBe(
      `Basic ${Buffer.from(`school-nonprod:${DEPLOYMENT_SECRET}`).toString('base64')}`,
    );

    expect(await service.createOrganisation('al-amal', 'Al Amal School')).toBe('created');
    const [orgUrl, org] = fetchMock.mock.calls[1] as [string, RequestInit];
    expect(orgUrl).toBe(`${ISSUER}/api/auth/oidc/organisations`);
    expect(JSON.parse(org.body as string)).toEqual({ key: 'al-amal', name: 'Al Amal School' });
    expect(await service.createOrganisation('al-noor', 'x')).toBe('taken');
    expect(await service.createOrganisation('admin', 'x')).toBe('reserved');
    // Malformed keys never leave this service.
    expect(await service.createOrganisation('A', 'x')).toBe('refused');
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it('adds staff with no email by employee number and gets their setup code (Identity ADR-0015)', async () => {
    const service = new IdentitySignInService(config(), prismaWith({}));
    const reply = (status: number, body: unknown) => ({
      ok: status < 300,
      status,
      json: () => Promise.resolve(body),
    });
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce(reply(201, { result: 'without-email', sub: 'identity-user-9' }))
      .mockResolvedValueOnce(reply(409, { error: 'employee_number_taken' }))
      .mockResolvedValueOnce(
        reply(200, {
          sub: 'identity-user-9',
          code: '12345678',
          expires_at: '2026-12-05T09:00:00.000Z',
          organisation: 'al-amal',
          employee_number: 'D-17',
        }),
      )
      .mockResolvedValueOnce(reply(409, { error: 'privileged_account' }))
      .mockRejectedValueOnce(new TypeError('fetch failed'));
    global.fetch = fetchMock;

    expect(await service.addStaffWithoutEmail('al-amal', 'al-amal', 'D-17')).toEqual({
      result: 'added',
      sub: 'identity-user-9',
    });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`${ISSUER}/api/auth/oidc/accounts`);
    expect(JSON.parse(init.body as string)).toEqual({
      employeeNumber: 'D-17',
      organisation: 'al-amal',
    });
    expect(await service.addStaffWithoutEmail('al-amal', 'al-amal', 'D-17')).toEqual({
      result: 'number-taken',
    });

    expect(await service.issueSetupCode('al-amal', 'al-amal', 'identity-user-9')).toEqual({
      ok: true,
      code: '12345678',
      expiresAt: '2026-12-05T09:00:00.000Z',
      organisation: 'al-amal',
      employeeNumber: 'D-17',
    });
    const [codeUrl, codeInit] = fetchMock.mock.calls[2] as [string, RequestInit];
    expect(codeUrl).toBe(`${ISSUER}/api/auth/oidc/accounts/setup-code`);
    expect(JSON.parse(codeInit.body as string)).toEqual({
      sub: 'identity-user-9',
      organisation: 'al-amal',
    });
    expect(await service.issueSetupCode('al-amal', 'al-amal', 'identity-user-9')).toEqual({
      ok: false,
      reason: 'privileged_account',
    });
    expect(await service.issueSetupCode('al-amal', 'al-amal', 'identity-user-9')).toEqual({
      ok: false,
      reason: 'unavailable',
    });
  });
  it("reads and sets the organisation's passkey rule (Identity ADR-0018)", async () => {
    const service = new IdentitySignInService(config(), prismaWith({}));
    const reply = (status: number, body: unknown) => ({
      ok: status < 300,
      status,
      json: () => Promise.resolve(body),
    });
    const answer = (rule: string) =>
      reply(200, {
        passkeys_available: true,
        password_rule: rule,
        stats: {
          people: 40,
          people_with_passkey: 3,
          admins_and_hr: 2,
          admins_and_hr_with_passkey: 1,
        },
      });
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce(answer('everyone'))
      .mockResolvedValueOnce(answer('passkey-holders'))
      .mockResolvedValueOnce(reply(400, { error: 'passkeys_unavailable' }))
      .mockResolvedValueOnce(reply(200, { password_rule: 'nobody' }));
    global.fetch = fetchMock;

    expect(await service.signInRule('al-amal', 'al-amal')).toEqual({
      ok: true,
      rule: { passkeysAvailable: true, passwordRule: 'everyone', people: 40, peopleWithPasskey: 3 },
    });
    const [url, read] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`${ISSUER}/api/auth/oidc/sign-in-rule`);
    expect(JSON.parse(read.body as string)).toEqual({ organisation: 'al-amal' });

    const set = await service.signInRule('al-amal', 'al-amal', {
      passwordRule: 'passkey-holders',
      requestedBy: 'school-user-1',
    });
    expect(set).toMatchObject({ ok: true, rule: { passwordRule: 'passkey-holders' } });
    expect(
      JSON.parse((fetchMock.mock.calls[1] as [string, RequestInit])[1].body as string),
    ).toEqual({
      password_rule: 'passkey-holders',
      requested_by: 'school-user-1',
      organisation: 'al-amal',
    });
    expect(
      await service.signInRule('al-amal', 'al-amal', {
        passwordRule: 'passkey-holders',
        requestedBy: 'x',
      }),
    ).toEqual({ ok: false, reason: 'passkeys_unavailable' });
    // An answer that is not a rule is no rule.
    expect(await service.signInRule('al-amal', 'al-amal')).toEqual({
      ok: false,
      reason: 'unavailable',
    });
    expect(service.passkeysPageUrl('ar')).toBe(
      `${ISSUER}/api/auth/passkeys?lang=ar&product=school`,
    );
  });
});

describe("a staff app's own sign-in screen, exchanged once (Identity ADR-0013)", () => {
  const config = (values: Record<string, string> = {}) =>
    new ConfigService({
      IDENTITY_SIGN_IN: 'enabled',
      IDENTITY_ISSUER: ISSUER,
      IDENTITY_SIGN_IN_REDIRECT_URI: REDIRECT,
      IDENTITY_SIGN_IN_CLIENTS: 'al-noor|school-al-noor|al-noor',
      IDENTITY_SIGN_IN_CLIENT_SECRETS: `school-al-noor=${SECRET}`,
      IDENTITY_PUBLIC_KEYS: JSON.stringify(KEYS),
      ...values,
    });
  // A compact JWT's shape only (no valid signature), built here so no token-shaped literal is
  // committed for the secret scan to flag.
  const part = (value: string): string => Buffer.from(value).toString('base64url');
  const APP_TOKEN = [part('{"alg":"ES256"}'), part('{"sub":"x"}'), part('signature')].join('.');
  const realFetch = global.fetch;
  afterEach(() => {
    global.fetch = realFetch;
  });

  /** Identity's answer, signed with the nonce School sent (read back from the request). */
  const identityAnswers = (claims: Record<string, unknown> = {}, typed = true) =>
    jest.fn().mockImplementation((_url: string, init: RequestInit) => {
      const nonce = new URLSearchParams(init.body as string).get('nonce') ?? '';
      const token = idToken({ nonce, ...claims });
      return Promise.resolve({
        ok: true,
        json: () =>
          Promise.resolve({
            access_token: token,
            id_token: token,
            token_type: 'N_A',
            ...(typed ? { issued_token_type: 'urn:ietf:params:oauth:token-type:id_token' } : {}),
          }),
      });
    });

  it("sends the app's token to Identity with School's own client and a fresh nonce, and verifies the answer", async () => {
    const service = new IdentitySignInService(config());
    expect(service.appSignInEnabled).toBe(true);
    const fetchMock = identityAnswers();
    global.fetch = fetchMock;

    expect(await service.exchangeAppSignIn(APP_TOKEN)).toEqual({
      ok: true,
      school: 'al-noor',
      claims: { subject: 'identity-user-1', email: 'teacher@alnoor.example', mfa: false },
    });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`${ISSUER}/api/auth/oidc/token`);
    const headers = init.headers as Record<string, string>;
    expect(headers.authorization).toBe(
      `Basic ${Buffer.from(`school-al-noor:${SECRET}`).toString('base64')}`,
    );
    const sent = Object.fromEntries(new URLSearchParams(init.body as string));
    expect(sent).toEqual({
      grant_type: 'urn:ietf:params:oauth:grant-type:token-exchange',
      subject_token: APP_TOKEN,
      subject_token_type: 'urn:ietf:params:oauth:token-type:access_token',
      requested_token_type: 'urn:ietf:params:oauth:token-type:id_token',
      nonce: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/),
    });
    // The secret travels only in the header.
    expect(init.body as string).not.toContain(SECRET);

    // A second exchange uses another nonce.
    await service.exchangeAppSignIn(APP_TOKEN);
    const [, again] = fetchMock.mock.calls[1] as [string, RequestInit];
    expect(new URLSearchParams(again.body as string).get('nonce')).not.toBe(sent.nonce);
  });

  it('reports a sign-in that used a second factor', async () => {
    const service = new IdentitySignInService(config());
    global.fetch = identityAnswers({ acr: 'mfa' });
    const result = await service.exchangeAppSignIn(APP_TOKEN);
    expect(result.ok && result.claims.mfa).toBe(true);
  });

  it('refuses a token of the wrong shape without calling Identity', async () => {
    const service = new IdentitySignInService(config());
    const fetchMock = jest.fn();
    global.fetch = fetchMock;
    for (const token of [
      undefined,
      42,
      '',
      'not-a-jwt',
      `${APP_TOKEN}.extra`,
      `a.b.${'c'.repeat(9000)}`,
    ]) {
      expect(await service.exchangeAppSignIn(token)).toEqual({ ok: false, reason: 'NO_TOKEN' });
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("refuses an answer that is not Identity's id token for this sign-in", async () => {
    const service = new IdentitySignInService(config());
    const cases: [Record<string, unknown>, string][] = [
      [{ nonce: 'someone-elses-nonce' }, 'NONCE'],
      [{ aud: 'docs-munaxa-group' }, 'AUDIENCE'],
      [{ org: 'al-amal' }, 'ORGANISATION'],
      [{ email_verified: false }, 'EMAIL'],
      [{ iss: 'https://evil.example' }, 'ISSUER'],
    ];
    for (const [claims, reason] of cases) {
      // identityAnswers signs with School's own nonce unless the case names another one.
      global.fetch = identityAnswers(claims);
      expect(await service.exchangeAppSignIn(APP_TOKEN)).toEqual({ ok: false, reason });
    }
    global.fetch = identityAnswers({}, false);
    expect(await service.exchangeAppSignIn(APP_TOKEN)).toEqual({
      ok: false,
      reason: 'NO_ID_TOKEN',
    });
  });

  it('fails closed when Identity refuses or cannot be reached', async () => {
    const service = new IdentitySignInService(config());
    global.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 400,
      json: () => Promise.resolve({ error: 'invalid_grant' }),
    });
    expect(await service.exchangeAppSignIn(APP_TOKEN)).toEqual({
      ok: false,
      reason: 'TOKEN_REFUSED',
    });
    global.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 503,
      json: () => Promise.resolve({ error: 'temporarily_unavailable' }),
    });
    expect(await service.exchangeAppSignIn(APP_TOKEN)).toEqual({
      ok: false,
      reason: 'UNAVAILABLE',
    });
    global.fetch = jest.fn().mockRejectedValue(new Error('down'));
    expect(await service.exchangeAppSignIn(APP_TOKEN)).toEqual({
      ok: false,
      reason: 'UNAVAILABLE',
    });
  });

  it('is off without Identity, and where a school code is needed', async () => {
    const off = new IdentitySignInService(config({ IDENTITY_SIGN_IN: 'disabled' }));
    expect(off.appSignInEnabled).toBe(false);
    expect(await off.exchangeAppSignIn(APP_TOKEN)).toEqual({ ok: false, reason: 'NOT_OFFERED' });
    const two = new IdentitySignInService(
      config({
        IDENTITY_SIGN_IN_CLIENTS: 'al-noor|school-al-noor|al-noor;al-amal|school-al-amal|al-amal',
        IDENTITY_SIGN_IN_CLIENT_SECRETS: `school-al-noor=${SECRET},school-al-amal=${SECRET}`,
      }),
    );
    expect(two.appSignInEnabled).toBe(false);
  });
});
