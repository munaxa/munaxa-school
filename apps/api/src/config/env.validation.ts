import { z } from 'zod';

import {
  identityClientSecrets,
  parseIdentityClients,
  parseIdentityKeys,
} from '../auth/identity-sign-in/identity-sign-in';

/**
 * Strongly-typed, fail-fast environment validation. The app refuses to boot if required
 * configuration is missing or malformed. Secrets are NEVER hardcoded — only read from env.
 */
export const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().positive().default(4000),
    API_GLOBAL_PREFIX: z.string().default('api'),
    API_VERSION: z.string().default('v1'),

    DATABASE_URL: z.string().url(),
    REDIS_URL: z.string().url().optional(),
    // Hybrid tenant-DB routing: JSON `{ "<tenantId>": "<connection url>" }` for siloed schools
    // (own/separate/on-prem database). Unset = every tenant shares the default DB. From secrets.
    TENANT_DATABASE_OVERRIDES: z.string().optional(),
    /** E-invoicing secrets master key (32 bytes, base64) — required only once a tenant enables it. */
    EINVOICE_MASTER_KEY: z.string().optional(),
    /** Set to '0' to disable the e-invoicing submission worker (tests). */
    EINVOICE_WORKER: z.string().optional(),
    /** Set to '0' to turn off the once-a-minute send of planned announcements (tests). */
    ANNOUNCEMENT_SCHEDULER: z.string().optional(),
    /**
     * Road directions in the Driver app (owner, 27 Dec 2026): '1' turns on Amazon Location route
     * calculation (needs geo-routes:CalculateRoutes on the task role). Off: no path is drawn.
     */
    BUS_DIRECTIONS: z.string().optional(),
    /** The Google service account key (JSON) that sends School's push notifications. */
    FCM_SERVICE_ACCOUNT_JSON: z.string().optional(),
    /** SMS gateway for fee reminders (no-op until both are set). */
    SMS_PROVIDER: z.string().optional(),
    SMS_API_KEY: z.string().optional(),
    /** Transactional email via Resend (no-op until the key is set). */
    RESEND_API_KEY: z.string().optional(),
    EMAIL_FROM: z.string().default('Munaxa <no-reply@munaxa.app>'),
    /** Sender for security/account emails (temporary passwords). Per spec: admin@munaxa.com. */
    EMAIL_FROM_ADMIN: z.string().default('Munaxa <admin@munaxa.com>'),
    /** Sender for finance/payment emails (settlement notifications). Dedicated payments mailbox. */
    EMAIL_FROM_FINANCE: z.string().default('Munaxa <payments@mail.munaxa.com>'),
    /**
     * Verified Resend domain used to auto-derive each school's own sender address
     * (`<tenant-slug>@<domain>`) for parent notifications, unless the school overrides it in
     * Notification Settings. One verified domain covers every school's local part.
     */
    EMAIL_SENDER_DOMAIN: z.string().default('mail.munaxa.com'),
    /** '1' enables the HIBP k-anonymity breach check on password set/change (fail-open). */
    PASSWORD_BREACH_CHECK: z.string().optional(),

    CORS_ORIGINS: z.string().default('http://localhost:3000'),

    // JWT (consumed in Phase 3; optional at foundation stage)
    JWT_ACCESS_SECRET: z.string().min(16).optional(),
    JWT_ACCESS_TTL: z.coerce.number().int().positive().default(900),
    JWT_REFRESH_SECRET: z.string().min(16).optional(),
    JWT_REFRESH_TTL: z.coerce.number().int().positive().default(2_592_000),

    SENTRY_DSN: z.string().optional(),
    SENTRY_TRACES_SAMPLE_RATE: z.coerce.number().min(0).max(1).default(0.1),

    /**
     * Where this installation's entitlements come from. `DATABASE` (default): the subscription
     * plane in this database, exactly as before. Development and test only: production refuses
     * it, set or defaulted, because a school without a subscription row is granted everything. `LICENSE_FILE`: a signed Munaxa licence on disk,
     * verified offline against the public keys below — for a school running Munaxa on its own
     * server. A licence that is missing or fails verification grants nothing; it never falls back
     * to the database's permissive "no subscription" behaviour. `CONTROL_PLANE`: the central Munaxa
     * subscription service, asked per tenant with this deployment's service credential — for
     * Munaxa-hosted School. A tenant it has no subscription for gets nothing beyond the core
     * modules, never the permissive default.
     */
    LICENSING_MODE: z.enum(['DATABASE', 'LICENSE_FILE', 'CONTROL_PLANE']).default('DATABASE'),
    /** The central service's origin, e.g. `https://control.munaxa.com`. */
    CONTROL_PLANE_URL: z.string().url().optional(),
    /** This deployment's service credential (`mxc_…`), issued in the Super Admin portal. A secret. */
    CONTROL_PLANE_TOKEN: z.string().min(20).optional(),
    LICENSE_FILE_PATH: z.string().min(1).optional(),
    /** JSON `[{"kid":"…","publicKey":"-----BEGIN PUBLIC KEY-----…"}]`. Public keys only. */
    LICENSE_PUBLIC_KEYS: z.string().min(1).optional(),
    LICENSE_ALGORITHM: z.enum(['ES256', 'RS256']).default('ES256'),
    LICENSE_INSTALLATION_ID: z.string().min(1).max(128).optional(),
    /** The signed revocation list Munaxa delivers next to the licence (`mxr1`). Optional. */
    LICENSE_REVOCATION_PATH: z.string().min(1).optional(),

    /**
     * Sign in with Munaxa Identity (auth/identity-sign-in). Off by default; password sign-in is
     * unchanged either way. See identity-sign-in.ts for the formats.
     */
    IDENTITY_SIGN_IN: z.enum(['enabled', 'disabled']).default('disabled'),
    /**
     * Whether staff may sign in with a School password: `disabled` (staff use Munaxa; parents and
     * students keep their passwords), `emergency` (as disabled, plus school and platform
     * administrators) or `enabled`. Unset: `disabled` in production, `enabled` elsewhere.
     */
    STAFF_PASSWORD_SIGN_IN: z.enum(['enabled', 'disabled', 'emergency']).optional(),
    IDENTITY_ISSUER: z.string().url().optional(),
    IDENTITY_SIGN_IN_REDIRECT_URI: z.string().url().optional(),
    /**
     * Where a School mobile app's "Sign in with Munaxa" returns: the app's verified link (https,
     * Android App Links / iOS universal links) or, outside production, its own scheme such as
     * `com.munaxa.teacher://signed-in`. Unset: the apps cannot sign in with Munaxa.
     * One or more addresses (teacher app, driver app…), separated by commas or spaces; an app
     * names its own with `return` (identity-sign-in.controller.ts).
     */
    IDENTITY_APP_REDIRECT_URI: z.string().min(1).optional(),
    /**
     * Testing only: `allowed` lets IDENTITY_APP_REDIRECT_URI use app schemes although NODE_ENV is
     * production, so test builds signed with a throwaway key can sign in before the store keys and
     * verified links exist. Any app on a phone could claim such a scheme; PKCE keeps a caught
     * hand-off useless, but never set this where real people sign in.
     */
    IDENTITY_APP_TEST_SCHEMES: z.enum(['allowed']).optional(),
    IDENTITY_SIGN_IN_CLIENTS: z.string().optional(),
    /**
     * The deployment's own Identity client (organisation `*` there), whose secret is in
     * IDENTITY_SIGN_IN_CLIENT_SECRETS: each school's organisation is then stored with the school,
     * so a new school needs no configuration change (walkthrough H-1).
     */
    IDENTITY_SIGN_IN_DEPLOYMENT_CLIENT: z.string().optional(),
    /**
     * `enabled`: carry out Munaxa Control's "New school" requests for this deployment (needs
     * LICENSING_MODE=CONTROL_PLANE and IDENTITY_SIGN_IN_DEPLOYMENT_CLIENT). Default `disabled`.
     */
    SCHOOL_ONBOARDING: z.enum(['enabled', 'disabled']).default('disabled'),
    /**
     * Deleting cancelled cloud schools once Munaxa Control's 90 days run out (20 Dec 2026): `enabled`
     * ONLY in the one deletion task (`node dist/deletion.js`), which holds the storage rights to
     * erase every version of a school's files; never in the API (security review 20 Dec, M-2).
     * Needs what `SCHOOL_ONBOARDING` needs. Default `disabled`.
     */
    SCHOOL_DELETION: z.enum(['enabled', 'disabled']).default('disabled'),
    /** A secret: `client-id=<secret>,...`. Never logged. */
    IDENTITY_SIGN_IN_CLIENT_SECRETS: z.string().optional(),
    /** A secret, read together with the one above: the deployment client's own (AWS cloud setup). */
    IDENTITY_SIGN_IN_CLIENT_SECRETS_CLOUD: z.string().optional(),
    /** JSON `[{"kid":"…","publicKey":"-----BEGIN PUBLIC KEY-----…"}]`. Identity's public keys only. */
    IDENTITY_PUBLIC_KEYS: z.string().optional(),

    THROTTLE_TTL: z.coerce.number().int().positive().default(60),
    THROTTLE_LIMIT: z.coerce.number().int().positive().default(120),
  })
  .superRefine((env, ctx) => {
    // Licensing, in every environment: a mode whose inputs are missing would boot and then
    // refuse every write, which reads as an outage rather than as the misconfiguration it is.
    if (env.LICENSING_MODE === 'LICENSE_FILE') {
      for (const key of [
        'LICENSE_FILE_PATH',
        'LICENSE_PUBLIC_KEYS',
        'LICENSE_INSTALLATION_ID',
      ] as const) {
        if (!env[key]) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: [key],
            message: 'required when LICENSING_MODE=LICENSE_FILE',
          });
        }
      }
      if (env.LICENSE_PUBLIC_KEYS) {
        const problem = publicKeysProblem(env.LICENSE_PUBLIC_KEYS);
        if (problem)
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['LICENSE_PUBLIC_KEYS'],
            message: problem,
          });
      }
    }

    if (env.LICENSING_MODE === 'CONTROL_PLANE') {
      for (const key of ['CONTROL_PLANE_URL', 'CONTROL_PLANE_TOKEN'] as const) {
        if (!env[key]) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: [key],
            message: 'required when LICENSING_MODE=CONTROL_PLANE',
          });
        }
      }
      // The credential travels in a header: never over plain HTTP outside a developer's machine.
      if (env.NODE_ENV === 'production' && env.CONTROL_PLANE_URL?.startsWith('http://')) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['CONTROL_PLANE_URL'],
          message: 'must be https in production',
        });
      }
    }

    const staffPasswords =
      env.STAFF_PASSWORD_SIGN_IN ?? (env.NODE_ENV === 'production' ? 'disabled' : 'enabled');
    if (staffPasswords !== 'enabled' && env.IDENTITY_SIGN_IN !== 'enabled') {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['STAFF_PASSWORD_SIGN_IN'],
        message:
          'staff sign in with Munaxa unless STAFF_PASSWORD_SIGN_IN=enabled, so IDENTITY_SIGN_IN must be enabled',
      });
    }
    for (const name of ['SCHOOL_ONBOARDING', 'SCHOOL_DELETION'] as const) {
      if (env[name] !== 'enabled') continue;
      if (env.LICENSING_MODE !== 'CONTROL_PLANE') {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: [name],
          message: 'needs LICENSING_MODE=CONTROL_PLANE: the requests come from Munaxa Control',
        });
      }
      if (env.IDENTITY_SIGN_IN !== 'enabled' || !env.IDENTITY_SIGN_IN_DEPLOYMENT_CLIENT) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: [name],
          message:
            "needs IDENTITY_SIGN_IN=enabled and IDENTITY_SIGN_IN_DEPLOYMENT_CLIENT: each new school gets its own Munaxa organisation through the deployment's client",
        });
      }
    }
    if (env.IDENTITY_SIGN_IN === 'enabled') {
      for (const key of [
        'IDENTITY_ISSUER',
        'IDENTITY_SIGN_IN_REDIRECT_URI',
        'IDENTITY_SIGN_IN_CLIENT_SECRETS',
        'IDENTITY_PUBLIC_KEYS',
      ] as const) {
        const present =
          key === 'IDENTITY_SIGN_IN_CLIENT_SECRETS'
            ? identityClientSecrets(env[key], env.IDENTITY_SIGN_IN_CLIENT_SECRETS_CLOUD) !== ''
            : Boolean(env[key]);
        if (!present) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: [key],
            message: 'required when IDENTITY_SIGN_IN=enabled',
          });
        }
      }
      if (!env.IDENTITY_SIGN_IN_CLIENTS && !env.IDENTITY_SIGN_IN_DEPLOYMENT_CLIENT) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['IDENTITY_SIGN_IN_CLIENTS'],
          message:
            'required when IDENTITY_SIGN_IN=enabled, unless IDENTITY_SIGN_IN_DEPLOYMENT_CLIENT is set',
        });
      }
      const { clients, deployment, problems } = parseIdentityClients(
        env.IDENTITY_SIGN_IN_CLIENTS ?? '',
        identityClientSecrets(
          env.IDENTITY_SIGN_IN_CLIENT_SECRETS,
          env.IDENTITY_SIGN_IN_CLIENT_SECRETS_CLOUD,
        ),
        env.IDENTITY_SIGN_IN_DEPLOYMENT_CLIENT ?? '',
      );
      for (const problem of problems) {
        const [key = 'IDENTITY_SIGN_IN_CLIENTS', ...rest] = problem.split(': ');
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: [key], message: rest.join(': ') });
      }
      if (clients.length === 0 && problems.length === 0 && env.IDENTITY_SIGN_IN_CLIENTS) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['IDENTITY_SIGN_IN_CLIENTS'],
          message: 'names no school',
        });
      }
      if (env.IDENTITY_PUBLIC_KEYS) {
        try {
          parseIdentityKeys(env.IDENTITY_PUBLIC_KEYS);
        } catch (error) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['IDENTITY_PUBLIC_KEYS'],
            message: `is not valid: ${(error as Error).message}`,
          });
        }
      }
      // The secrets must be School's own: never a key this service already holds for another use.
      const others = [env.JWT_ACCESS_SECRET, env.JWT_REFRESH_SECRET, env.CONTROL_PLANE_TOKEN];
      if (
        clients.some((client) => others.includes(client.secret)) ||
        (deployment !== null && others.includes(deployment.secret))
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['IDENTITY_SIGN_IN_CLIENT_SECRETS'],
          message: 'reuses another secret this service holds',
        });
      }
      if (env.IDENTITY_APP_REDIRECT_URI) {
        const addresses = appRedirectUris(env.IDENTITY_APP_REDIRECT_URI);
        const valid = (address: string): boolean => {
          let app: URL;
          try {
            app = new URL(address);
          } catch {
            return false;
          }
          const https = app.protocol === 'https:';
          // A custom scheme can be claimed by any app on the device; production returns only to a
          // link the operating system has verified belongs to the School app.
          const custom = /^[a-z][a-z0-9+.-]*\.[a-z0-9+.-]+:$/.test(app.protocol);
          return (
            app.hash === '' &&
            app.search === '' &&
            (https ||
              (custom &&
                (env.NODE_ENV !== 'production' || env.IDENTITY_APP_TEST_SCHEMES === 'allowed')))
          );
        };
        if (
          addresses.length === 0 ||
          addresses.length > MAX_APP_REDIRECT_URIS ||
          new Set(addresses).size !== addresses.length ||
          !addresses.every(valid)
        ) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['IDENTITY_APP_REDIRECT_URI'],
            message:
              env.NODE_ENV === 'production' && env.IDENTITY_APP_TEST_SCHEMES !== 'allowed'
                ? 'must be an https link the app has verified, without query or fragment'
                : 'https, or a reverse-domain app scheme (com.example.app://…), without query or fragment',
          });
        }
        if (!env.JWT_REFRESH_SECRET) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['JWT_REFRESH_SECRET'],
            message: 'required with IDENTITY_APP_REDIRECT_URI (it seals the hand-off to the app)',
          });
        }
      }
      if (env.NODE_ENV === 'production') {
        for (const key of ['IDENTITY_ISSUER', 'IDENTITY_SIGN_IN_REDIRECT_URI'] as const) {
          if (env[key] && !env[key].startsWith('https://')) {
            ctx.addIssue({
              code: z.ZodIssueCode.custom,
              path: [key],
              message: 'must be https in production',
            });
          }
        }
      }
    }

    // Production hardening: secrets that are conveniences in dev are mandatory in production.
    if (env.NODE_ENV !== 'production') return;
    // `DATABASE` is also what an unset variable means, and it grants every module to a school with
    // no subscription row, so a production deployment that forgot to say how it is licensed would
    // run unlicensed. It must name a source that fails closed.
    if (env.LICENSING_MODE === 'DATABASE') {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['LICENSING_MODE'],
        message:
          'production needs LICENSE_FILE or CONTROL_PLANE; DATABASE (also the default when unset) is permissive for schools without a subscription',
      });
    }
    if (!env.JWT_ACCESS_SECRET) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['JWT_ACCESS_SECRET'],
        message: 'required in production',
      });
    }
    if (!env.JWT_REFRESH_SECRET) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['JWT_REFRESH_SECRET'],
        message: 'required in production',
      });
    }
    if (env.JWT_ACCESS_SECRET && env.JWT_ACCESS_SECRET === env.JWT_REFRESH_SECRET) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['JWT_REFRESH_SECRET'],
        message: 'must differ from JWT_ACCESS_SECRET in production',
      });
    }
  });

export type Env = z.infer<typeof envSchema>;

export interface LicensePublicKey {
  kid: string;
  publicKey: string;
}

/** Parses `LICENSE_PUBLIC_KEYS`. Throws on anything that is not a non-empty array of keys. */
export function parseLicensePublicKeys(raw: string): LicensePublicKey[] {
  const parsed: unknown = JSON.parse(raw);
  if (!Array.isArray(parsed) || parsed.length === 0) throw new Error('not a non-empty array');
  return parsed.map((entry: unknown) => {
    const e = entry as Record<string, unknown>;
    if (typeof e.kid !== 'string' || typeof e.publicKey !== 'string') {
      throw new Error('each key needs a kid and a publicKey');
    }
    return { kid: e.kid, publicKey: e.publicKey };
  });
}

function publicKeysProblem(raw: string): string | null {
  try {
    const keys = parseLicensePublicKeys(raw);
    // An installation holding a private key could sign its own licence.
    if (keys.some((k) => /PRIVATE KEY/.test(k.publicKey))) {
      return 'holds a private key; an installation holds public keys only';
    }
    return null;
  } catch (error) {
    return `is not valid: ${(error as Error).message}`;
  }
}

export function validateEnv(config: Record<string, unknown>): Env {
  const parsed = envSchema.safeParse(config);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((i) => `  - ${i.path.join('.')}: ${i.message}`)
      .join('\n');
    throw new Error(`Invalid environment configuration:\n${issues}`);
  }
  return parsed.data;
}

/** Most app return addresses IDENTITY_APP_REDIRECT_URI may hold. */
export const MAX_APP_REDIRECT_URIS = 8;

/** The app return addresses in IDENTITY_APP_REDIRECT_URI (comma- or space-separated), in order. */
export const appRedirectUris = (value: string | undefined): string[] =>
  (value ?? '').split(/[\s,]+/).filter((address) => address !== '');
