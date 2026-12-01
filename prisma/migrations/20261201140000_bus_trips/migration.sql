-- Live bus trips for the Munaxa Driver app (docs/security/bus-tracking.md).
-- The assigned driver starts a trip; the phone sends positions until it ends. A position is
-- stored only inside a trip, and points are deleted after 30 days.

-- New school role for drivers (additive). Role keys are stored as text; the enum mirrors them.
ALTER TYPE "RoleKey" ADD VALUE IF NOT EXISTS 'BusDriver';

-- CreateEnum
CREATE TYPE "BusTripEndReason" AS ENUM ('DRIVER', 'OFFICE', 'TIMEOUT', 'IDLE');

-- CreateTable
CREATE TABLE "BusTrip" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "busId" UUID NOT NULL,
    "driverId" UUID NOT NULL,
    "routeId" UUID,
    "tripRound" INTEGER,
    "startedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endedAt" TIMESTAMPTZ(6),
    "endReason" "BusTripEndReason",
    "lastLat" DOUBLE PRECISION,
    "lastLng" DOUBLE PRECISION,
    "lastHeading" DOUBLE PRECISION,
    "lastAt" TIMESTAMPTZ(6),
    "anchorLat" DOUBLE PRECISION,
    "anchorLng" DOUBLE PRECISION,
    "movedAt" TIMESTAMPTZ(6),
    "pointCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "BusTrip_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BusTripPoint" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "tripId" UUID NOT NULL,
    "lat" DOUBLE PRECISION NOT NULL,
    "lng" DOUBLE PRECISION NOT NULL,
    "accuracy" DOUBLE PRECISION,
    "speed" DOUBLE PRECISION,
    "heading" DOUBLE PRECISION,
    "recordedAt" TIMESTAMPTZ(6) NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BusTripPoint_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "BusTrip_tenantId_idx" ON "BusTrip"("tenantId");
CREATE INDEX "BusTrip_tenantId_startedAt_idx" ON "BusTrip"("tenantId", "startedAt");
CREATE INDEX "BusTrip_busId_endedAt_idx" ON "BusTrip"("busId", "endedAt");
CREATE INDEX "BusTrip_driverId_idx" ON "BusTrip"("driverId");
CREATE INDEX "BusTripPoint_tenantId_recordedAt_idx" ON "BusTripPoint"("tenantId", "recordedAt");
CREATE INDEX "BusTripPoint_tripId_recordedAt_idx" ON "BusTripPoint"("tripId", "recordedAt");

-- At most one open trip per bus (not expressible in the Prisma schema).
CREATE UNIQUE INDEX "BusTrip_one_open_per_bus" ON "BusTrip"("busId") WHERE "endedAt" IS NULL;

-- AddForeignKey
ALTER TABLE "BusTrip" ADD CONSTRAINT "BusTrip_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "BusTrip" ADD CONSTRAINT "BusTrip_busId_fkey" FOREIGN KEY ("busId") REFERENCES "Bus"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "BusTrip" ADD CONSTRAINT "BusTrip_driverId_fkey" FOREIGN KEY ("driverId") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "BusTripPoint" ADD CONSTRAINT "BusTripPoint_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "BusTripPoint" ADD CONSTRAINT "BusTripPoint_tripId_fkey" FOREIGN KEY ("tripId") REFERENCES "BusTrip"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Row-level security: each school sees only its own trips and points.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['BusTrip', 'BusTripPoint'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON %I', t);
    EXECUTE format($f$
      CREATE POLICY tenant_isolation ON %I
        USING ("tenantId" = app_current_tenant() OR app_is_platform())
        WITH CHECK ("tenantId" = app_current_tenant() OR app_is_platform())
    $f$, t);
  END LOOP;
END $$;

-- Give every existing school the new BusDriver system role. Its permissions are granted by the
-- boot-time RBAC sync (RbacSyncService), which aligns every system role with the code baseline.
-- Platform context for this statement only, so the Role policy admits the cross-school insert.
SELECT set_config('app.is_platform', 'on', false);
INSERT INTO "Role" ("id", "tenantId", "key", "scope", "isSystem", "createdAt", "updatedAt")
SELECT gen_random_uuid(), r."tenantId", 'BusDriver', 'SCHOOL', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM "Role" r
WHERE r."key" = 'Teacher' AND r."tenantId" IS NOT NULL AND r."isSystem" = true
ON CONFLICT ("tenantId", "key") DO NOTHING;
SELECT set_config('app.is_platform', 'off', false);
