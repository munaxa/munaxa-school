-- Students no longer read their own attendance or behaviour notes; their parents do (owner,
-- 26 Dec 2026). The boot-time RBAC sync only adds grants, so take these two away from the
-- system Student role of every school here.
-- Platform context for this statement only, so the RolePermission policy admits the cross-school delete.
SELECT set_config('app.is_platform', 'on', false);
DELETE FROM "RolePermission" rp
USING "Role" r, "Permission" p
WHERE rp."roleId" = r."id"
  AND rp."permissionId" = p."id"
  AND r."key" = 'Student'
  AND r."isSystem" = true
  AND p."key" IN ('attendance:read', 'behavior:read');
SELECT set_config('app.is_platform', 'off', false);
