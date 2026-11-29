/**
 * Whether staff may sign in with a School password (STAFF_PASSWORD_SIGN_IN). `enabled`: everyone
 * may. `disabled`: only parents and students; staff sign in with Munaxa. `emergency`: as disabled,
 * plus school and platform administrators, for when Identity cannot be reached. Production
 * defaults to `disabled`; development and tests to `enabled`.
 */
export type StaffPasswordSignIn = 'enabled' | 'disabled' | 'emergency';

export const staffPasswordSignIn = (
  value: string | undefined,
  nodeEnv = process.env.NODE_ENV,
): StaffPasswordSignIn =>
  value === 'enabled' || value === 'disabled' || value === 'emergency'
    ? value
    : nodeEnv === 'production'
      ? 'disabled'
      : 'enabled';

/** Roles that sign in with a School password whatever STAFF_PASSWORD_SIGN_IN says: families. */
export const PASSWORD_ROLES: ReadonlySet<string> = new Set<string>(['Parent', 'Student']);

/**
 * Whether an account with these roles signs in with a School password rather than with Munaxa:
 * parents and students do; anyone holding any other role is staff.
 */
export const usesSchoolPassword = (roles: readonly string[]): boolean =>
  roles.length > 0 && roles.every((role) => PASSWORD_ROLES.has(role));
