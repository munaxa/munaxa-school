-- Class times per grade (owner, 26 Dec 2026): a school sets, for one or more grades, when the first
-- class starts, how many classes a day and how long each is, the minutes between classes, and the
-- breaks (short break or lunch) with their length and the class each comes after. The Timetable
-- fills class times in from it, and the apps show the real breaks. Existing timetables keep the
-- times typed by hand until the school chooses to apply its class times to them.

-- CreateTable
CREATE TABLE "ClassTimes" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "campusId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "firstClassStart" TEXT NOT NULL,
    "classCount" INTEGER NOT NULL,
    "classMinutes" INTEGER NOT NULL,
    "minutesBetweenClasses" INTEGER NOT NULL DEFAULT 0,
    "breaks" JSONB NOT NULL DEFAULT '[]',
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "ClassTimes_pkey" PRIMARY KEY ("id")
);

-- AlterTable
ALTER TABLE "Grade" ADD COLUMN "classTimesId" UUID;

-- CreateIndex
CREATE INDEX "ClassTimes_tenantId_campusId_idx" ON "ClassTimes"("tenantId", "campusId");
CREATE INDEX "ClassTimes_campusId_idx" ON "ClassTimes"("campusId");

-- AddForeignKey
ALTER TABLE "Grade" ADD CONSTRAINT "Grade_classTimesId_fkey" FOREIGN KEY ("classTimesId") REFERENCES "ClassTimes"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "ClassTimes" ADD CONSTRAINT "ClassTimes_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ClassTimes" ADD CONSTRAINT "ClassTimes_campusId_fkey" FOREIGN KEY ("campusId") REFERENCES "Campus"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Row-level security: each school sees only its own class times.
ALTER TABLE "ClassTimes" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ClassTimes" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON "ClassTimes";
CREATE POLICY tenant_isolation ON "ClassTimes"
  USING ("tenantId" = app_current_tenant() OR app_is_platform())
  WITH CHECK ("tenantId" = app_current_tenant() OR app_is_platform());
