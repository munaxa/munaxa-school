# ADR-0003 — Staff with no email sign in with the school's organisation and their employee number

- **Status:** Accepted (owner request and decision, 2 Dec 2026)
- **Date:** 2026-12-02
- **Builds on:** Munaxa Identity ADR-0015 (employee number sign-in), Work ADR-0083

## Context

Owner request (2 Dec 2026): "School staff should also sign in like Work, the driver does not have
work email or the office boy." The owner's decision for Work holds here too: a person with no email
gets a **one-time setup code from their administrator** (3 days, used once) and chooses their own
password. The administrator never sets or sees a password.

Until now every School user had an email, and a Munaxa sign-in was matched to its School user by
Identity's subject, or on first use by the verified email in the id token.

## Decision

1. **`User.email` may be null** (migration `20261202120000_staff_without_email`). The unique index
   on `(tenantId, email)` is unchanged (two NULLs never clash). A database check
   (`User_without_email_munaxa_only`) forbids a School password or a Firebase link on a user with no
   email: they sign in with Munaxa only.
2. **Giving access without email.** `POST /users/app-access/employees/:id` takes
   `withoutEmail: true` (and no `email`). Only for a school that signs in with Munaxa, only with the
   employee record's own `employeeNumber` (Identity's shape: a letter or digit, then up to 63
   letters, digits, `.`, `_`, `/`, `-`), and never with a role that runs the school: platform roles,
   SchoolAdmin, Principal, VicePrincipal, FinanceOfficer, Accountant, HR, or any role (custom ones
   included) holding a permission that runs the school, its money or its people (`tenant:manage`,
   `school:manage`, `user:manage`, `role:manage`, `finance:manage|approve|export|transfer-billing`,
   `fee:override`, `transaction:create`, `payroll:prepare`, `hr:sensitive:read` and the `hr:*:manage`
   permissions). The same check runs when a user's roles change, when a role's permissions are
   edited while staff with no email hold it (refused), and again when a setup code is asked for.
3. **Identity adds them by number.** School asks Identity (`POST /api/auth/oidc/accounts` with
   `employeeNumber` and no `email`, the school's own client credentials) and stores the `sub` it
   answers as the user's `identitySubject`. `POST /users/:id/munaxa-without-email` asks again (Identity
   answers the same account for the same client). A number another Munaxa sign-in in the same
   organisation holds is refused (`number-taken`).
4. **Signing in.** The id token of an account with no address carries no `email` (Identity
   ADR-0015). School accepts such a token and finds the user **by subject only**; a token with no
   email and an unknown subject signs nobody in. A token that has an email must still have it
   verified.
5. **The setup code.** `POST /users/:id/setup-code` (`user:manage`, `Cache-Control: no-store`)
   needs the administrator to have signed in within the last 15 minutes ("Sign in again"), then
   checks the account here (no email, added at Identity, not disabled or suspended, not the
   administrator's own, no role that runs the school), writes `user.setup_code.issue` to the audit
   log (never the code), then asks Identity (`POST /api/auth/oidc/accounts/setup-code`, the school's
   client, naming the administrator as `requested_by` for Identity's audit event). Identity re-checks
   its own rules (daily limit, privileged accounts). The code, the
   organisation and the number are shown to the administrator once.
6. **No email means no email paths.** Resending an invitation, resetting a School password and
   adding an address are refused for such a user; Forgot password by email finds nobody.
7. **The apps.** The Teacher and Munaxa Driver apps (one Flutter codebase) offer "Sign in with your
   employee number": organisation, number, password. After the first sign-in the phone keeps the
   organisation and shows it as one line with "Change", so only the number and password are typed
   (owner request, 2 Dec 2026, like a connection setting). "First time, or have a setup code from
   your administrator?" redeems the code and sets the password on the app's own screens.

## Consequences

- A driver or office helper can use the Driver or Teacher app with no email at all.
- Someone who forgets their password asks their administrator for a new code.
- People who run the school keep an email and the emailed reset; their accounts cannot be taken
  over through a setup code.
- Users with no email show as "No email (signs in with employee number)" in the admin.

## Alternatives considered

- A placeholder address per person: would look like a real address to every email path.
- Administrator sets a temporary password: rejected by the owner's decision for Work.
