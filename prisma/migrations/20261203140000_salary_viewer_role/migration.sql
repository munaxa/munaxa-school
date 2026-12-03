-- Salaries are seen only through the Salary viewer role (owner decision, 3 Dec 2026).
-- New school role (additive). Role keys are stored as text; the enum mirrors them.
ALTER TYPE "RoleKey" ADD VALUE IF NOT EXISTS 'SalaryViewer';

-- Give every existing school the new SalaryViewer system role. Its permission (hr:salary:read) is
-- created and granted by the boot-time RBAC sync (RbacSyncService), which aligns every system role
-- with the code baseline. No user is given the role here: a school administrator gives it.
-- Platform context for this statement only, so the Role policy admits the cross-school insert.
SELECT set_config('app.is_platform', 'on', false);
INSERT INTO "Role" ("id", "tenantId", "key", "scope", "isSystem", "createdAt", "updatedAt")
SELECT gen_random_uuid(), r."tenantId", 'SalaryViewer', 'SCHOOL', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM "Role" r
WHERE r."key" = 'Teacher' AND r."tenantId" IS NOT NULL AND r."isSystem" = true
ON CONFLICT ("tenantId", "key") DO NOTHING;
SELECT set_config('app.is_platform', 'off', false);
