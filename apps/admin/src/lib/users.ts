'use client';

import { authFetch } from './auth';

export type UserStatus = 'INVITED' | 'ACTIVE' | 'SUSPENDED' | 'DISABLED';

export interface UserSummary {
  id: string;
  /** Null for staff with no email, who sign in with the school and their employee number. */
  email: string | null;
  username: string | null;
  firstNameEn: string | null;
  lastNameEn: string | null;
  firstNameAr: string | null;
  lastNameAr: string | null;
  phone: string | null;
  status: UserStatus;
  mustChangePassword: boolean;
  lastLoginAt: string | null;
  roles: Array<{ id: string; key: string; nameEn: string | null }>;
  /** Signed in with Munaxa at least once. */
  munaxaLinked?: boolean;
}

/**
 * What Munaxa Identity did when School asked it to invite a staff member. `invited`/`reinvited`:
 * an email with a link to choose a password went out. `exists`: they already have a Munaxa account.
 * `company-sign-in`: they sign in with Microsoft or Google. `disabled`, `refused`, `unavailable`:
 * nothing was sent.
 */
export type MunaxaInvitation =
  | 'invited'
  | 'reinvited'
  | 'exists'
  | 'company-sign-in'
  | 'disabled'
  | 'recently'
  | 'refused'
  | 'unavailable';

/** How a new account was told how to sign in: a temporary School password, or a Munaxa invite. */
export interface SignInDelivery {
  temporaryPassword?: string;
  emailed?: boolean;
  munaxaInvitation?: MunaxaInvitation;
  /** Staff with no email: whether Munaxa added them by their employee number. */
  munaxaWithoutEmail?: MunaxaWithoutEmail;
  /** A one-time setup code for staff with no email, shown once. */
  setupCode?: SetupCode;
}

/** What Munaxa did when asked to add a staff member with no email, by their employee number. */
export type MunaxaWithoutEmail = 'added' | 'number-taken' | 'refused' | 'recently' | 'unavailable';

/** What the person types, with the code, to choose their own password at Munaxa. */
export interface SetupCode {
  code: string;
  expiresAt: string;
  organisation: string;
  employeeNumber: string;
}

export interface AppAccessResult extends SignInDelivery {
  userId: string;
  email: string | null;
  employeeNumber?: string;
  created: boolean;
  linked: string[];
}

export type AppAccessKind = 'parents' | 'students' | 'employees';

/** A record a new account could be connected to, for the administrator to confirm. */
export interface LinkCandidate {
  kind: 'parent' | 'employee';
  id: string;
  name: string;
}

async function json<T>(res: Response): Promise<T> {
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { message?: string | string[] };
    const message = Array.isArray(body.message) ? body.message.join(', ') : body.message;
    throw new Error(message ?? `Request failed (${res.status})`);
  }
  return (await res.json()) as T;
}

export const usersApi = {
  list: () => authFetch('/users').then((r) => json<UserSummary[]>(r)),
  create: (data: {
    email: string;
    username?: string;
    firstNameEn?: string;
    lastNameEn?: string;
    firstNameAr?: string;
    lastNameAr?: string;
    phone?: string;
    roleIds: string[];
    /** Confirmed records to connect, as `parent:<id>` or `employee:<id>`. */
    linkRecords?: string[];
  }) =>
    authFetch('/users', { method: 'POST', body: JSON.stringify(data) }).then((r) =>
      json<SignInDelivery & { user: UserSummary; linked: string[] }>(r),
    ),
  linkCandidates: (email: string, roleIds: string[]) =>
    authFetch('/users/link-candidates', {
      method: 'POST',
      body: JSON.stringify({ email, roleIds }),
    }).then((r) => json<LinkCandidate[]>(r)),
  resendInvitation: (id: string) =>
    authFetch(`/users/${id}/munaxa-invitation`, { method: 'POST' }).then((r) =>
      json<{ munaxaInvitation: MunaxaInvitation }>(r),
    ),
  setupCode: (id: string) =>
    authFetch(`/users/${id}/setup-code`, { method: 'POST' }).then((r) => json<SetupCode>(r)),
  addWithoutEmailAgain: (id: string) =>
    authFetch(`/users/${id}/munaxa-without-email`, { method: 'POST' }).then((r) =>
      json<{ munaxaWithoutEmail: MunaxaWithoutEmail }>(r),
    ),
  grantAppAccess: (
    kind: AppAccessKind,
    recordId: string,
    data: { email?: string; roleIds?: string[]; withoutEmail?: boolean },
  ) =>
    authFetch(`/users/app-access/${kind}/${recordId}`, {
      method: 'POST',
      body: JSON.stringify(data),
    }).then((r) => json<AppAccessResult>(r)),
  update: (
    id: string,
    data: {
      email?: string;
      username?: string;
      firstNameEn?: string;
      lastNameEn?: string;
      firstNameAr?: string;
      lastNameAr?: string;
      phone?: string;
      status?: UserStatus;
    },
  ) =>
    authFetch(`/users/${id}`, { method: 'PATCH', body: JSON.stringify(data) }).then((r) =>
      json<UserSummary>(r),
    ),
  setRoles: (id: string, roleIds: string[]) =>
    authFetch(`/users/${id}/roles`, { method: 'PUT', body: JSON.stringify({ roleIds }) }).then(
      (r) => json<UserSummary>(r),
    ),
  resetPassword: (id: string) =>
    authFetch(`/users/${id}/reset-password`, { method: 'POST' }).then((r) =>
      json<{ temporaryPassword: string; emailed: boolean }>(r),
    ),
};
