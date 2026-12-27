-- "Draw best route" (owner, 27 Dec 2026): the office marks the school on the map once, asks for
-- the best order of a route's stops and homes by driving time, and saves it. Drivers follow the
-- saved order.

-- AlterTable
ALTER TABLE "Campus" ADD COLUMN "lat" DOUBLE PRECISION;
ALTER TABLE "Campus" ADD COLUMN "lng" DOUBLE PRECISION;
-- A stop moved after the order was saved shows the office that the route changed.
ALTER TABLE "BusStop" ADD COLUMN "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- CreateTable: only keys and totals, never a road line or a copy of a home's position.
CREATE TABLE "BusRouteOrder" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "routeId" UUID NOT NULL,
    "points" JSONB,
    "distanceMetres" INTEGER,
    "durationSeconds" INTEGER,
    "savedAt" TIMESTAMPTZ(6),
    "savedByUserId" UUID,
    "draftPoints" JSONB,
    "draftDistance" INTEGER,
    "draftDuration" INTEGER,
    "draftAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "BusRouteOrder_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "BusRouteOrder_routeId_key" ON "BusRouteOrder"("routeId");
CREATE INDEX "BusRouteOrder_tenantId_idx" ON "BusRouteOrder"("tenantId");

-- AddForeignKey
ALTER TABLE "BusRouteOrder" ADD CONSTRAINT "BusRouteOrder_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "BusRouteOrder" ADD CONSTRAINT "BusRouteOrder_routeId_fkey" FOREIGN KEY ("routeId") REFERENCES "BusRoute"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Row-level security: each school sees only its own routes' order (it holds homes).
ALTER TABLE "BusRouteOrder" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "BusRouteOrder" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON "BusRouteOrder";
CREATE POLICY tenant_isolation ON "BusRouteOrder"
  USING ("tenantId" = app_current_tenant() OR app_is_platform())
  WITH CHECK ("tenantId" = app_current_tenant() OR app_is_platform());
