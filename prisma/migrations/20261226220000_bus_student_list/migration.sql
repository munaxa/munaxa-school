-- Bus student list (owner, 26 Dec 2026): the driver, or the bus assistant on their own phone, ticks
-- each child on and off the bus in the Driver app. Parents are told. A parent can say their child
-- is not riding on a day (morning, afternoon or both); the child then leaves the driver's list and
-- the parent can be reminded that morning.

-- AlterEnum
ALTER TYPE "BusEventType" ADD VALUE 'NOT_HERE_AM';
ALTER TYPE "BusEventType" ADD VALUE 'NOT_HERE_PM';

-- AlterTable
ALTER TABLE "Bus" ADD COLUMN "assistantId" UUID;
ALTER TABLE "BusAttendanceEvent" ADD COLUMN "tripId" UUID;

-- CreateTable
CREATE TABLE "StudentBusSkip" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "studentId" UUID NOT NULL,
    "date" DATE NOT NULL,
    "morning" BOOLEAN NOT NULL DEFAULT false,
    "afternoon" BOOLEAN NOT NULL DEFAULT false,
    "remind" BOOLEAN NOT NULL DEFAULT true,
    "remindedAt" TIMESTAMPTZ(6),
    "createdById" UUID,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "StudentBusSkip_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Bus_assistantId_idx" ON "Bus"("assistantId");
CREATE INDEX "BusAttendanceEvent_tripId_idx" ON "BusAttendanceEvent"("tripId");
CREATE UNIQUE INDEX "StudentBusSkip_tenantId_studentId_date_key" ON "StudentBusSkip"("tenantId", "studentId", "date");
CREATE INDEX "StudentBusSkip_tenantId_date_idx" ON "StudentBusSkip"("tenantId", "date");
CREATE INDEX "StudentBusSkip_studentId_idx" ON "StudentBusSkip"("studentId");

-- AddForeignKey
ALTER TABLE "Bus" ADD CONSTRAINT "Bus_assistantId_fkey" FOREIGN KEY ("assistantId") REFERENCES "Employee"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "BusAttendanceEvent" ADD CONSTRAINT "BusAttendanceEvent_tripId_fkey" FOREIGN KEY ("tripId") REFERENCES "BusTrip"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "StudentBusSkip" ADD CONSTRAINT "StudentBusSkip_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "StudentBusSkip" ADD CONSTRAINT "StudentBusSkip_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "Student"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Row-level security: each school sees only its own not-riding days.
ALTER TABLE "StudentBusSkip" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "StudentBusSkip" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON "StudentBusSkip";
CREATE POLICY tenant_isolation ON "StudentBusSkip"
  USING ("tenantId" = app_current_tenant() OR app_is_platform())
  WITH CHECK ("tenantId" = app_current_tenant() OR app_is_platform());
