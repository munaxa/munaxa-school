-- ============================================================================
-- New school in one action (walkthrough H-1, 29 Nov 2026).
--
-- The school's own Munaxa Identity organisation, served by this deployment's Identity client
-- (IDENTITY_SIGN_IN_DEPLOYMENT_CLIENT). Written once, when Munaxa Control's "New school" is
-- carried out (apps/api/src/onboarding), so a new school needs no configuration change and no
-- restart. A school with its own client in IDENTITY_SIGN_IN_CLIENTS ignores it.
--
-- Additive and nullable: no row changes. The "Tenant" policy already limits writes to the platform
-- context. One school per organisation: a school never shares its organisation.
-- ============================================================================
ALTER TABLE "Tenant" ADD COLUMN "identityOrganisation" TEXT;

CREATE UNIQUE INDEX "Tenant_identityOrganisation_key" ON "Tenant"("identityOrganisation");

ALTER TABLE "Tenant" ADD CONSTRAINT "Tenant_identityOrganisation_format"
  CHECK ("identityOrganisation" IS NULL OR (
    "identityOrganisation" ~ '^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$'
    AND "identityOrganisation" NOT LIKE 'munaxa%'));
