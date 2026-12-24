/**
 * The Content-Security-Policy of every page, with a fresh nonce.
 *
 * next.config.mjs gives every response a policy whose `script-src` allows `'unsafe-inline'`,
 * because the App Router writes its payload in inline scripts. For pages, src/middleware.ts also
 * sends this policy: the same directives, but scripts run only when they carry this request's
 * nonce, which Next adds to its own scripts when it finds the nonce in the request's policy, and
 * the root layout adds to its theme script. An injected `<script>` has no nonce and does not run.
 * `'strict-dynamic'` lets a script that carries the nonce load the chunks it needs.
 *
 * Keep the other directives the same as next.config.mjs.
 */

/** The request header the root layout reads the nonce from. */
export const NONCE_HEADER = 'x-nonce';

const originOf = (raw: string | undefined, httpsOnly: boolean): string => {
  try {
    if (!raw) return '';
    const url = new URL(raw);
    return httpsOnly && url.protocol !== 'https:' ? '' : url.origin;
  } catch {
    return '';
  }
};

export const scriptSource = (nonce: string, production: boolean): string =>
  `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${production ? '' : " 'unsafe-eval'"}`;

export const pageContentSecurityPolicy = ({
  production,
  nonce,
  apiUrl = process.env.NEXT_PUBLIC_API_URL,
  mapBaseUrl = process.env.NEXT_PUBLIC_MAP_BASE_URL,
}: {
  readonly production: boolean;
  readonly nonce: string;
  readonly apiUrl?: string;
  readonly mapBaseUrl?: string;
}): string =>
  [
    "default-src 'self'",
    scriptSource(nonce, production),
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    `connect-src 'self' ${originOf(apiUrl, false)} ${originOf(mapBaseUrl || 'https://maps.munaxa.com', true)} https://*.ingest.sentry.io`
      .replace(/\s+/g, ' ')
      .trim(),
    "worker-src 'self'",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "object-src 'none'",
  ].join('; ');

/** A fresh, unguessable nonce for one page: 128 random bits, base64. */
export const freshNonce = (): string => {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return btoa(String.fromCharCode(...bytes));
};
