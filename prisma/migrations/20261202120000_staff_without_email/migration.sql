-- ============================================================================
-- Staff with no email (owner request, 2 Dec 2026; Identity ADR-0015).
--
-- A driver or an office helper may have no email at all. They sign in to Munaxa with the school's
-- organisation, their employee number and a password they chose with a one-time setup code from
-- their administrator. School finds them by Identity's subject, stored when access is given.
--
-- Such a School user has no email, so the column becomes nullable. The unique index on
-- (tenantId, email) is unchanged: Postgres never counts two NULLs as a clash. A user with no email
-- must already be connected to Identity or be waiting to be (INVITED), and never has a School
-- password: they cannot sign in any other way.
-- ============================================================================
ALTER TABLE "User" ALTER COLUMN "email" DROP NOT NULL;

ALTER TABLE "User" ADD CONSTRAINT "User_without_email_munaxa_only"
  CHECK ("email" IS NOT NULL OR ("passwordHash" IS NULL AND "firebaseUid" IS NULL));
