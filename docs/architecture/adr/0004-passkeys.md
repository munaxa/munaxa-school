# ADR-0004 — Passkeys: the school's sign-in setting and the Passkeys link

- **Status:** Accepted (owner: "Ok build that" and "Yes, all four rules", 14 Dec 2026)
- **Date:** 2026-12-14
- **Builds on:** Munaxa Identity ADR-0018 (passkeys), Work ADR-0102

## Context

Passkeys live in Munaxa Identity. A company can say who signs in with a passkey only: everyone
keeps their password (default), admins and HR only, or everyone who has a passkey. The rule is the
organisation's, so a company with Work and School has one setting.

## Decision

1. **Settings > Sign-in and passkeys** (`/settings/sign-in`, `user:manage`). School's API reads and
   sets the rule through Identity's `POST /api/auth/oidc/sign-in-rule` with this school's client
   secret, the way it already invites staff and issues setup codes (`GET`/`PUT /api/v1/sign-in-rule`).
   A change needs a School sign-in in the last 15 minutes, is confirmed in a pop-up, and is written to
   School's audit log as well as Identity's.
2. The page offers "Everyone keeps their password" and "Everyone who has a passkey". "Admins and HR
   only" is shown only when the company chose it in Work: School's roles live in School, so Identity
   cannot tell who School's administrators are.
3. **Passkeys** beside Sign out, where the deployment signs in with Munaxa:
   `GET /api/v1/auth/identity/passkeys?lang=` sends the browser to Identity's own Passkeys page.

## Consequences

- Nobody without a passkey is affected by any choice. Someone who cannot use their passkey gets back
  in when the school chooses "Everyone keeps their password" again.
- The staff apps (Teacher, Driver) sign in on their own screen with a password. When Identity
  answers `passkey_required`, the app says so and offers "Continue in the browser": Identity's page
  there offers the passkey, and the browser returns to the app through its return address. The apps
  do not yet ask the phone for a passkey themselves (Work's Android app does, Work ADR-0102).
