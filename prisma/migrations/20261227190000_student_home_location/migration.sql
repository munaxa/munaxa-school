-- Student home location (owner, 27 Dec 2026): the office sets where a child lives on a map (the
-- parent points at it at registration). The parent may later send or move it from the Parent app
-- within 2 km of the office's point. Children with no shared stop are picked up at home, and the
-- Driver app shows the home on its map. Drivers never set it.

-- CreateEnum
CREATE TYPE "HomeLocationSource" AS ENUM ('OFFICE', 'PARENT');

-- CreateTable
CREATE TABLE "StudentHomeLocation" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "studentId" UUID NOT NULL,
    "lat" DOUBLE PRECISION NOT NULL,
    "lng" DOUBLE PRECISION NOT NULL,
    "anchorLat" DOUBLE PRECISION,
    "anchorLng" DOUBLE PRECISION,
    "confirmedAt" TIMESTAMPTZ(6),
    "source" "HomeLocationSource" NOT NULL,
    "updatedByUserId" UUID,
    "parentChangedAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "StudentHomeLocation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "StudentHomeLocation_tenantId_studentId_key" ON "StudentHomeLocation"("tenantId", "studentId");
CREATE UNIQUE INDEX "StudentHomeLocation_studentId_key" ON "StudentHomeLocation"("studentId");
CREATE INDEX "StudentHomeLocation_tenantId_parentChangedAt_idx" ON "StudentHomeLocation"("tenantId", "parentChangedAt");

-- AddForeignKey
ALTER TABLE "StudentHomeLocation" ADD CONSTRAINT "StudentHomeLocation_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "StudentHomeLocation" ADD CONSTRAINT "StudentHomeLocation_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "Student"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Row-level security: each school sees only its own children's homes.
ALTER TABLE "StudentHomeLocation" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "StudentHomeLocation" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON "StudentHomeLocation";
CREATE POLICY tenant_isolation ON "StudentHomeLocation"
  USING ("tenantId" = app_current_tenant() OR app_is_platform())
  WITH CHECK ("tenantId" = app_current_tenant() OR app_is_platform());
