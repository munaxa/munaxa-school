-- Safer absence alerts (owner, 26 Dec 2026). A parent's absence alert now waits 10 minutes so a
-- mistake or a late student can be fixed first; if the driver had the student on the bus that
-- morning the alert is held and the office is asked to check; a wrong alert that was already sent
-- is followed by "your child is at school"; and a fixed mistake no longer blocks a real alert
-- later the same day. One row per alert; StudentAttendance."parentNotifiedAt" is no longer used.

-- CreateEnum
CREATE TYPE "AbsenceAlertState" AS ENUM ('WAITING', 'HELD_BUS', 'SENT', 'CORRECTED', 'CANCELLED', 'DISMISSED');

-- CreateTable
CREATE TABLE "StudentAbsenceAlert" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "studentId" UUID NOT NULL,
    "sectionId" UUID NOT NULL,
    "date" DATE NOT NULL,
    "classNumber" INTEGER NOT NULL DEFAULT 0,
    "state" "AbsenceAlertState" NOT NULL DEFAULT 'WAITING',
    "dueAt" TIMESTAMPTZ(6) NOT NULL,
    "heldAt" TIMESTAMPTZ(6),
    "sentAt" TIMESTAMPTZ(6),
    "correctedAt" TIMESTAMPTZ(6),
    "closedAt" TIMESTAMPTZ(6),
    "closedById" UUID,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "StudentAbsenceAlert_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "StudentAbsenceAlert_tenantId_studentId_date_idx" ON "StudentAbsenceAlert"("tenantId", "studentId", "date");
CREATE INDEX "StudentAbsenceAlert_tenantId_state_date_idx" ON "StudentAbsenceAlert"("tenantId", "state", "date");
CREATE INDEX "StudentAbsenceAlert_state_dueAt_idx" ON "StudentAbsenceAlert"("state", "dueAt");
CREATE INDEX "StudentAbsenceAlert_studentId_idx" ON "StudentAbsenceAlert"("studentId");

-- AddForeignKey
ALTER TABLE "StudentAbsenceAlert" ADD CONSTRAINT "StudentAbsenceAlert_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "StudentAbsenceAlert" ADD CONSTRAINT "StudentAbsenceAlert_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "Student"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Row-level security: each school sees only its own alerts.
ALTER TABLE "StudentAbsenceAlert" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "StudentAbsenceAlert" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON "StudentAbsenceAlert";
CREATE POLICY tenant_isolation ON "StudentAbsenceAlert"
  USING ("tenantId" = app_current_tenant() OR app_is_platform())
  WITH CHECK ("tenantId" = app_current_tenant() OR app_is_platform());
