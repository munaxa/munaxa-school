-- Homework hand-ins: the teacher marks each student handed in, late, missing or excused.
-- The first time a student is marked missing, their parents get one notification.

-- CreateEnum
CREATE TYPE "HomeworkHandInStatus" AS ENUM ('HANDED_IN', 'LATE', 'MISSING', 'EXCUSED');

-- CreateTable
CREATE TABLE "HomeworkHandIn" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "homeworkId" UUID NOT NULL,
    "studentId" UUID NOT NULL,
    "status" "HomeworkHandInStatus" NOT NULL,
    "markedById" UUID,
    "parentNotifiedAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "HomeworkHandIn_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "HomeworkHandIn_homeworkId_studentId_key" ON "HomeworkHandIn"("homeworkId", "studentId");
CREATE INDEX "HomeworkHandIn_tenantId_idx" ON "HomeworkHandIn"("tenantId");
CREATE INDEX "HomeworkHandIn_studentId_idx" ON "HomeworkHandIn"("studentId");

-- AddForeignKey
ALTER TABLE "HomeworkHandIn" ADD CONSTRAINT "HomeworkHandIn_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "HomeworkHandIn" ADD CONSTRAINT "HomeworkHandIn_homeworkId_fkey" FOREIGN KEY ("homeworkId") REFERENCES "Homework"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "HomeworkHandIn" ADD CONSTRAINT "HomeworkHandIn_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "Student"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Row-level security: each school sees only its own hand-ins.
ALTER TABLE "HomeworkHandIn" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "HomeworkHandIn" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON "HomeworkHandIn";
CREATE POLICY tenant_isolation ON "HomeworkHandIn"
  USING ("tenantId" = app_current_tenant() OR app_is_platform())
  WITH CHECK ("tenantId" = app_current_tenant() OR app_is_platform());
