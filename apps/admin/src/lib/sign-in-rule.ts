'use client';

import { authFetch } from './auth';

/** Who signs in with a passkey only (Identity ADR-0018, School ADR-0004). */
export type PasswordRule = 'everyone' | 'admins-and-hr' | 'passkey-holders';

export type SignInRuleView =
  | {
      available: true;
      passkeysAvailable: boolean;
      passwordRule: PasswordRule;
      people: number;
      peopleWithPasskey: number;
    }
  | { available: false };

async function json<T>(res: Response): Promise<T> {
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { message?: string | string[] };
    const message = Array.isArray(body.message) ? body.message.join(', ') : body.message;
    throw new Error(message ?? `Request failed (${res.status})`);
  }
  return (await res.json()) as T;
}

export const signInRuleApi = {
  get: () => authFetch('/sign-in-rule').then((r) => json<SignInRuleView>(r)),
  set: (passwordRule: PasswordRule) =>
    authFetch('/sign-in-rule', { method: 'PUT', body: JSON.stringify({ passwordRule }) }).then(
      (r) => json<SignInRuleView>(r),
    ),
};

/** Identity's own Passkeys page, through School's API (it knows Identity's address). */
export const passkeysHref = (locale: string): string =>
  `/api/v1/auth/identity/passkeys?lang=${locale === 'ar' ? 'ar' : 'en'}`;
