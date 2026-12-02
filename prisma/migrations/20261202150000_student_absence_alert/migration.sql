-- Absence alert to parents: when a student is marked absent for today, their parents get one
-- bilingual notification for that day. `parentNotifiedAt` records the one mark that sent it, so
-- re-syncing, correcting or marking another class period never messages the parents twice.
ALTER TABLE "StudentAttendance" ADD COLUMN "parentNotifiedAt" TIMESTAMPTZ(6);
