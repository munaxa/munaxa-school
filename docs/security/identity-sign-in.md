# Sign in with Munaxa Identity

School signs its **staff** in through **Munaxa Identity** (munaxa-identity ADR-0008): one Munaxa
sign-in, with Identity's MFA, lockout, session revocation and Microsoft or Google company sign-in.
Since 26 Nov 2026 (owner decision) staff have no School password sign-in in production; parents
and students keep theirs (see "Staff passwords" below).

## How it works

1. The sign-in page shows **Sign in with Munaxa** when `IDENTITY_SIGN_IN=enabled`
   (`GET /api/v1/auth/identity/enabled`). The person enters the school code and presses it.
2. `GET /api/v1/auth/identity/start?school=<code>` looks up that school's Identity client, sets a
   short-lived binding cookie (state, nonce, PKCE verifier; `httpOnly`, `SameSite=Lax`,
   `__Host-` in production) and redirects to Identity's authorize endpoint.
3. Identity signs the person in (or reuses their session) and returns to
   `GET /api/v1/auth/identity/callback` with a code. Only the browser that started the flow is
   accepted (state must match the cookie; the cookie is spent either way).
4. School redeems the code at Identity's token endpoint with the client secret and the PKCE
   verifier, then verifies the id token: ES256 under `IDENTITY_PUBLIC_KEYS`, issuer, audience,
   expiry, nonce, the organisation the client is bound to, and a verified email.
5. School signs in the **existing, active** School user of that school with that email. Nobody is
   created, and roles and permissions stay School's own. Identity's subject is stored on first
   use (`User.identitySubject`); from then on only that Identity account signs in as this user.
6. The ordinary School session cookies are set and the browser continues to the portal.

### Administrators need two-step verification

Users holding a platform role, `SchoolAdmin`, `Principal`, `VicePrincipal`, `FinanceOfficer`,
`Accountant` or `HR` sign in through Identity only when Identity says the sign-in used a second
factor (`acr: "mfa"` in the id token). This is checked when the account is first linked by its
checked email and again at every sign-in, so a person promoted after linking is covered too.
Without it the page says `?identity=mfa-required` and nothing is linked.

Identity only marks an address verified when it was shown to belong to the person (company
directory, a used recovery link, or an operator's recorded confirmation; munaxa-identity#34), and
School refuses an id token whose `email_verified` is not `true`.

### Staff passwords

`STAFF_PASSWORD_SIGN_IN` decides whether staff may still use a School password, on the web
sign-in page (`POST /auth/login`) and in the mobile apps (`POST /auth/login`, `POST /auth/session`):

| Value | Who may sign in without Munaxa |
| --- | --- |
| `disabled` (production default) | Parents and students only (users whose every role is `Parent` or `Student`) |
| `emergency` | As `disabled`, plus `SchoolAdmin` and platform roles; each such sign-in is audited as `auth.login.emergency` |
| `enabled` (default outside production) | Everyone |

The check runs only after the password is proved, so it reveals nothing to someone without it; a
refused staff sign-in answers `403 Staff sign in with Munaxa` and is audited as
`auth.login.password_disabled`. The API refuses to start with `disabled` or `emergency` unless
`IDENTITY_SIGN_IN=enabled`, so staff are never left with no way in. The web sign-in page reads the
setting from `GET /api/v1/auth/identity/enabled` and shows only **Sign in with Munaxa**
(`disabled`), or tucks the password form under "Emergency sign-in" (`emergency`).

`emergency` is for an Identity outage: switch it on, sign in, switch it off. School has no second
factor of its own, so an emergency sign-in is password only: keep it off, alert on every
`auth.login.emergency` audit event, and revoke the sessions it opened once Identity is back.

Outcomes the sign-in page explains: `?identity=unavailable` (school not configured),
`failed` (cancelled, expired, or any protocol check failed), `no-account` (no School user with
that email, or already linked to another Identity account), `blocked` (account disabled,
suspended, or the school's subscription refuses sign-in), `mfa-required` (an administrator
without two-step verification). The exact reason is in the API log and
the audit trail (`auth.identity.*`), never in the address bar.

## The teacher app (and the Munaxa Driver app)

The teacher app, and the Munaxa Driver app the same way, signs staff in the same way, in the **system browser** (iOS
`ASWebAuthenticationSession`, Android Custom Tabs; never a web view, RFC 8252):

1. The app makes a PKCE verifier and opens
   `GET /api/v1/auth/identity/start?school=<code>&app=<S256 challenge>&return=<its address>`.
   `IDENTITY_APP_REDIRECT_URI` lists every app's return address (comma-separated, at most 8, no
   duplicates). `return` must equal one of them exactly, or School stays on its own sign-in page
   and sends nothing to any app; without `return`, the first address is used. Only the address's
   position in that list is kept in the binding cookie, never the address itself.
2. The ordinary flow above runs in the browser. At the callback School sets **no** web cookies: it
   sends the browser to that app's return address with `#handoff=<sealed>` (or `#error=<outcome>`,
   the same outcomes as the web page), in the fragment, which never reaches a server.
3. The app redeems it: `POST /api/v1/auth/identity/app-session {handoff, verifier}` returns the
   ordinary mobile token pair.

The hand-off is the new session's refresh token sealed (AES-256-GCM, key derived from
`JWT_REFRESH_SECRET`) with the app's challenge and a two-minute expiry. It is useless without the
verifier, and redeeming rotates the refresh token, so a second redemption is refresh-token reuse
and ends that session. Administrators still need Identity's two-step verification.

**Return address.** Production accepts only an https link that the operating system has verified
belongs to the app (Android App Links, iOS universal links, iOS 17.4+), because any app can claim a
custom scheme. Outside production a reverse-domain scheme is accepted, the app's default
`com.munaxa.teacher://signed-in` (`--dart-define=MUNAXA_SIGN_IN_RETURN=…` changes it). The app's
`android/` and `ios/` folders register that scheme per flavor (the `flutter_web_auth_2` callback
activity on Android, `CFBundleURLTypes` on iOS). For https, the release build adds the associated
domain and the `assetlinks.json` / `apple-app-site-association` files on the School host, which
need the store signing keys (`apps/mobile/RELEASE.md`). Until then the app signs in through
Munaxa on a development build only.

### On the app's own screen (owner, 1 Dec 2026)

Tamer asked for "the regular mobile app login like other applications". The staff apps now ask for
the Munaxa email and password, then the two-step code, on their own screens (Identity ADR-0012),
and use the browser above only for Microsoft or Google, for setting two-step up and for a required
password change:

1. The app posts the email and password to Identity's `POST /api/auth/native/password` (client
   `school-mobile`, JSON), then the code to `/native/two-step`, or the organisation the person
   picked to `/native/organization`. Identity runs its ordinary sign-in: lockout, limits, the same
   answer for a wrong address and a wrong password. The password goes to Identity only, never to
   School, and is never stored on the phone.
2. Identity answers an access token for that sign-in. The app sends it at once to
   `POST /api/v1/auth/identity/app-sign-in {accessToken}`.
3. School exchanges it at Identity's token endpoint with its own client secret (Identity ADR-0013,
   RFC 8693 token exchange) for the id token its browser callback gets, with a fresh nonce of its
   own, and verifies it exactly as at the callback (issuer, audience, nonce, a checked address, the
   organisation). Identity accepts this only for a sign-in of an app that names this client
   (`school-mobile|…|<School's client>` in `IDENTITY_NATIVE_CLIENTS`), once, within five minutes of
   the sign-in, and it ends the app's Identity session as it answers.
4. School signs the person in as after the callback (`AuthService.signInWithIdentity`: the school
   of the organisation, the linked or checked account, two-step for administrators) and answers the
   ordinary mobile token pair. Refusals carry `code`: `failed`, `unavailable`, `no-school`,
   `unverified-email`, `mfa-required`, `blocked` or `no-account`. A failure of School itself after
   the exchange (the database, a bug) is logged and answers `unavailable`, never `no-account`.
5. The app keeps School's pair only. If it cannot finish (reading the person fails), it ends that
   School session with `POST /auth/logout` as well as forgetting it, and revokes Identity's tokens
   if School refused them. The app signs in on its own screen only when both `IDENTITY_URL` and
   School's `API_URL` are https; otherwise it uses the browser sign-in.

It works where Sign in with Munaxa needs no school code (`schoolCodeOptional`: the deployment's
client, or a deployment with one school); `GET /auth/identity/enabled` says so as `appSignIn`.

## Configuration

| Variable | Value |
| --- | --- |
| `IDENTITY_SIGN_IN` | `enabled` or `disabled` (default) |
| `IDENTITY_ISSUER` | Identity's issuer (its `MUNAXA_TOKEN_ISSUER`), https in production |
| `IDENTITY_SIGN_IN_REDIRECT_URI` | `https://<school host>/api/v1/auth/identity/callback` |
| `IDENTITY_SIGN_IN_DEPLOYMENT_CLIENT` | The deployment's own Identity client (organisation `*` in Identity), for every school made by Control's **New school** (below). Its secret is in `IDENTITY_SIGN_IN_CLIENT_SECRETS` |
| `IDENTITY_SIGN_IN_CLIENTS` | Optional with the above: `school-slug\|client-id\|identity-organisation`, `;` between schools, for a school with its own client |
| `SCHOOL_ONBOARDING` | `enabled`: carry out Control's **New school** requests (needs `LICENSING_MODE=CONTROL_PLANE` and the deployment client). Default `disabled` |
| `IDENTITY_SIGN_IN_CLIENT_SECRETS` | `client-id=<secret>`, `,` between. A secret: from the secret store only |
| `IDENTITY_PUBLIC_KEYS` | Identity's public signing keys, the same JSON Work reads |
| `IDENTITY_APP_REDIRECT_URI` | Optional: where the staff apps' sign-ins return (teacher, driver; comma-separated, above). Needs `JWT_REFRESH_SECRET` |
| `IDENTITY_APP_TEST_SCHEMES` | Testing only: `allowed` accepts app schemes (`com.munaxa.driver://signed-in`) although `NODE_ENV=production`, for test builds signed with a throwaway key. Any app could claim the scheme (PKCE keeps a caught hand-off useless, but a look-alike app could run its own sign-in), so never where real people sign in. Logged at start-up |
| `STAFF_PASSWORD_SIGN_IN` | `disabled`, `emergency` or `enabled`; unset: `disabled` in production, `enabled` elsewhere |

The API refuses to start when the switch is on and any of these is missing or malformed, when a
client has no secret, or when a client secret equals another secret School holds.

## A new school in one action (Munaxa Control)

The way to add a school (walkthrough H-1, 29 Nov 2026). Once per deployment:

- Identity: one client for the deployment, `school-<env>|*|https://<school host>/api/v1/auth/identity/callback`
  in `IDENTITY_OIDC_CLIENTS`, its secret in Identity's bundle, the client named in
  `IDENTITY_OIDC_ORGANISATION_CLIENTS` and `IDENTITY_OIDC_INVITE_CLIENTS`, invitations on.
- School: `IDENTITY_SIGN_IN_DEPLOYMENT_CLIENT=school-<env>` with the same secret in
  `IDENTITY_SIGN_IN_CLIENT_SECRETS`, and `SCHOOL_ONBOARDING=enabled`.

Then, for every school, an operator fills in **New school** in Munaxa Control (customer, school
name and code, the principal, the plan). Within a minute this deployment (`src/onboarding`):

1. asks Identity for the school's **own** organisation (default: the school code). Never Munaxa
   Group's: `munaxa…` is refused by Control, this service, Identity and both databases;
2. creates the school with that organisation (`Tenant.identityOrganisation`), its roles and the
   principal (SchoolAdmin, no School password), as `school:provision` does. A school code that
   belongs to another school is never taken over (`SCHOOL_CODE_TAKEN`), and a school code that
   already has its own client in `IDENTITY_SIGN_IN_CLIENTS` is refused (`SCHOOL_CLIENT_CONFIGURED`);
3. asks Identity to invite the principal into that organisation (an email with a link to choose a
   password, which also checks the address);
4. tells Control the school's tenant id; Control links it to the customer and starts the plan.

Nothing is restarted and no configuration changes. Each step is safe to repeat; a request Control
marks failed (a short code) can be tried again from Control. Staff then sign in with the school
code: School reads the school's organisation and names it to Identity (`organization`), which
refuses any organisation the deployment's client does not serve; the id token's `org` must match.

## Pairing a school with its own client (older way)

1. In Identity, add a client for the school: `IDENTITY_OIDC_CLIENTS` gets
   `school-<slug>|<identity organisation>|https://<school host>/api/v1/auth/identity/callback`
   (Terraform `identity_oidc_clients`), and its secret goes into Identity's secret bundle.
2. The same secret goes into School's secret bundle as `IDENTITY_SIGN_IN_CLIENT_SECRETS`.
3. Add `<slug>|school-<slug>|<identity organisation>` to `IDENTITY_SIGN_IN_CLIENTS` and switch
   `IDENTITY_SIGN_IN=enabled`.
4. Turn on invitations in Identity (`IDENTITY_OIDC_ACCOUNT_INVITES=enabled`, which needs its
   password recovery and email delivery). Then the school adds its own staff: on **Users** (New
   user) or on an employee's page (**Give app access**), School creates the School user without a
   School password and asks Identity, with the school's client credentials, to invite the person.
   Identity creates the account in the school's organisation only and emails a link to choose a
   password; using it checks the address. Someone who already has a Munaxa account, or whose
   domain uses company sign-in, gets no email and simply signs in. **Send Munaxa invitation
   again** on the user re-sends it. Without invitations, an operator creates the account as
   before (`operator-cli`). Administrators turn on two-step verification in Identity.

## App access (connecting accounts to people)

The parent app, the student app, the teacher app and staff self-service find a person by the
School account connected to their record (`Parent`, `Student`, `Teacher`, `Employee` `userId`).
**Give app access** on a parent (Parents list), a student or an employee page finds the School
user with that email (any letter case) or creates one, and connects it:

- parents and students get a temporary School password, shown once to the admin and emailed;
- staff are invited through Munaxa as above (role: Teacher when the employee teaches, otherwise
  the role the admin picks), and the employee's teacher record is connected too.

When a user is created on **Users**, the form shows the one parent record (Parent role) or
employee record (staff roles) with the same email that is not yet connected
(`POST /api/v1/users/link-candidates`), and connects it only when the admin ticks it
(`linkRecords`). Those emails are set by the registrar and HR, who need not hold `user:manage`, so
they never decide on their own which records a new login opens. A record or an account already
connected is never moved. All routes need `user:manage`
(`POST /api/v1/users/app-access/{parents|students|employees}/:id`).

**Forgot password** on the School sign-in page sends a temporary School password only to someone
who may sign in with one (`STAFF_PASSWORD_SIGN_IN`): staff who sign in with Munaxa get nothing
(the same reply, audit `reset.skipped_munaxa`) and reset their password at Munaxa.

## Staff with no email (owner request, 2 Dec 2026)

Drivers and office helpers may have no email. They are given access with "No email: signs in with
the school and employee number" on the staff record, sign in to Munaxa with the organisation, their
employee number and a password they chose with a one-time setup code from their administrator
(Users, "Give setup code"), and are found by Identity's subject only. They can never hold a role
that runs the school. See [ADR-0003](../architecture/adr/0003-staff-without-email.md) and Identity
ADR-0015.

## Known limits
- `GET /api/v1/auth/identity/start` answers differently for a school code that is configured and
  one that is not. School codes are not secret (people type them on the sign-in page), and the
  route is rate limited; accepted.

- A temporary School password that was never changed is discarded at the person's first sign-in
  through Identity (audit `auth.identity.temporary_password_discarded`), so they are not sent to
  School's change-password page; an invited user becomes active then.
- Removing a person in Identity stops new sign-ins at once; an existing School session lasts until
  its refresh token expires or the person signs out (School sessions are School's own).
