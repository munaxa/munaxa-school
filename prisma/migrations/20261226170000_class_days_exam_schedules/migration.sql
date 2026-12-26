-- Daily class summaries and exam schedules (owner, 26 Dec 2026): what schools send on WhatsApp
-- today. Teachers write what each subject studied that day; the office publishes each grade's exam
-- timetable. Students and parents read both in their apps.

CREATE TABLE "ClassDay" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "sectionId" UUID NOT NULL,
    "date" DATE NOT NULL,
    "noteToParents" TEXT,
    "sentAt" TIMESTAMPTZ(6),
    "sentById" UUID,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "ClassDay_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ClassDay_sectionId_date_key" ON "ClassDay"("sectionId", "date");
CREATE INDEX "ClassDay_tenantId_sectionId_date_idx" ON "ClassDay"("tenantId", "sectionId", "date");
ALTER TABLE "ClassDay" ADD CONSTRAINT "ClassDay_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ClassDay" ADD CONSTRAINT "ClassDay_sectionId_fkey" FOREIGN KEY ("sectionId") REFERENCES "Section"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "ClassDayEntry" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "classDayId" UUID NOT NULL,
    "subject" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "writtenById" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "ClassDayEntry_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ClassDayEntry_classDayId_subject_key" ON "ClassDayEntry"("classDayId", "subject");
CREATE INDEX "ClassDayEntry_tenantId_classDayId_idx" ON "ClassDayEntry"("tenantId", "classDayId");
ALTER TABLE "ClassDayEntry" ADD CONSTRAINT "ClassDayEntry_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ClassDayEntry" ADD CONSTRAINT "ClassDayEntry_classDayId_fkey" FOREIGN KEY ("classDayId") REFERENCES "ClassDay"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "ExamSchedule" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "gradeId" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "publishedAt" TIMESTAMPTZ(6),
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,
    "deletedAt" TIMESTAMPTZ(6),
    CONSTRAINT "ExamSchedule_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ExamSchedule_tenantId_gradeId_idx" ON "ExamSchedule"("tenantId", "gradeId");
ALTER TABLE "ExamSchedule" ADD CONSTRAINT "ExamSchedule_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ExamSchedule" ADD CONSTRAINT "ExamSchedule_gradeId_fkey" FOREIGN KEY ("gradeId") REFERENCES "Grade"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "ExamScheduleEntry" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "examScheduleId" UUID NOT NULL,
    "date" DATE NOT NULL,
    "subject" TEXT NOT NULL,
    "material" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "ExamScheduleEntry_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ExamScheduleEntry_tenantId_examScheduleId_date_idx" ON "ExamScheduleEntry"("tenantId", "examScheduleId", "date");
ALTER TABLE "ExamScheduleEntry" ADD CONSTRAINT "ExamScheduleEntry_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ExamScheduleEntry" ADD CONSTRAINT "ExamScheduleEntry_examScheduleId_fkey" FOREIGN KEY ("examScheduleId") REFERENCES "ExamSchedule"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Row-level security: each school sees only its own rows.
DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['ClassDay', 'ClassDayEntry', 'ExamSchedule', 'ExamScheduleEntry'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON %I', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I USING ("tenantId" = app_current_tenant() OR app_is_platform()) WITH CHECK ("tenantId" = app_current_tenant() OR app_is_platform())',
      t);
  END LOOP;
END $$;
