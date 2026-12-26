-- Exams per grade (owner, 26 Dec 2026): each semester a grade can have a first month exam, a second
-- month exam, participation marks and a final exam. The school turns each one on or off per grade
-- and sets the mark it is out of. Teachers then pick the exam instead of typing its name. Grades
-- that are not set up keep working as before (the teacher names the mark).

-- CreateEnum
CREATE TYPE "ExamKind" AS ENUM ('FIRST_MONTH', 'SECOND_MONTH', 'PARTICIPATION', 'FINAL');

-- CreateTable
CREATE TABLE "GradeExam" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "gradeId" UUID NOT NULL,
    "kind" "ExamKind" NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "maxMark" DECIMAL(6,2) NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "GradeExam_pkey" PRIMARY KEY ("id")
);

-- AlterTable
ALTER TABLE "GradeRecord" ADD COLUMN "examKind" "ExamKind";

-- CreateIndex
CREATE UNIQUE INDEX "GradeExam_gradeId_kind_key" ON "GradeExam"("gradeId", "kind");
CREATE INDEX "GradeExam_tenantId_gradeId_idx" ON "GradeExam"("tenantId", "gradeId");

-- AddForeignKey
ALTER TABLE "GradeExam" ADD CONSTRAINT "GradeExam_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "GradeExam" ADD CONSTRAINT "GradeExam_gradeId_fkey" FOREIGN KEY ("gradeId") REFERENCES "Grade"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Row-level security: each school sees only its own exam settings.
ALTER TABLE "GradeExam" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "GradeExam" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON "GradeExam";
CREATE POLICY tenant_isolation ON "GradeExam"
  USING ("tenantId" = app_current_tenant() OR app_is_platform())
  WITH CHECK ("tenantId" = app_current_tenant() OR app_is_platform());
