/**
 * The organisation's passkey rule as Identity answers it (Identity ADR-0018, School ADR-0004):
 * whether people who have a passkey still sign in with their password, and how many have one.
 */
export const PASSWORD_RULES = ['everyone', 'admins-and-hr', 'passkey-holders'] as const;
export type PasswordRule = (typeof PASSWORD_RULES)[number];

export const isPasswordRule = (value: unknown): value is PasswordRule =>
  typeof value === 'string' && (PASSWORD_RULES as readonly string[]).includes(value);

export interface SignInRule {
  readonly passkeysAvailable: boolean;
  readonly passwordRule: PasswordRule;
  readonly people: number;
  readonly peopleWithPasskey: number;
}

const count = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : undefined;

/** Identity's answer, or undefined when it is not one. */
export const signInRuleFrom = (body: Record<string, unknown>): SignInRule | undefined => {
  const stats = body['stats'];
  const rule = body['password_rule'];
  if (typeof body['passkeys_available'] !== 'boolean' || !isPasswordRule(rule)) return undefined;
  if (typeof stats !== 'object' || stats === null) return undefined;
  const people = count((stats as Record<string, unknown>)['people']);
  const withPasskey = count((stats as Record<string, unknown>)['people_with_passkey']);
  if (people === undefined || withPasskey === undefined) return undefined;
  return {
    passkeysAvailable: body['passkeys_available'],
    passwordRule: rule,
    people,
    peopleWithPasskey: withPasskey,
  };
};
