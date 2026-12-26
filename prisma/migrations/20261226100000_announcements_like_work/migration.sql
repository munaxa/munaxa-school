-- School announcements brought up to Work's level (owner, 26 Dec 2026): the office writes the title
-- and the message in English and/or Arabic, and sends now, at a set time, or keeps a draft. A sent
-- announcement can be withdrawn, which takes it off every reader's list. Phones get a push in the
-- language the app is set to, so each device remembers it.
CREATE TYPE "AnnouncementStatus" AS ENUM ('DRAFT', 'SCHEDULED', 'SENT', 'WITHDRAWN');

ALTER TABLE "Announcement"
  ADD COLUMN "titleEn" TEXT,
  ADD COLUMN "titleAr" TEXT,
  ADD COLUMN "bodyEn" TEXT,
  ADD COLUMN "bodyAr" TEXT,
  ADD COLUMN "status" "AnnouncementStatus" NOT NULL DEFAULT 'SENT',
  ADD COLUMN "publishAt" TIMESTAMPTZ(6),
  ADD COLUMN "sentAt" TIMESTAMPTZ(6),
  ADD COLUMN "withdrawnAt" TIMESTAMPTZ(6);

-- Everything written before today went out when it was written.
UPDATE "Announcement" SET "sentAt" = "createdAt" WHERE "sentAt" IS NULL;

-- The once-a-minute check finds due scheduled announcements across schools.
CREATE INDEX "Announcement_status_publishAt_idx" ON "Announcement"("status", "publishAt");

ALTER TABLE "DeviceToken" ADD COLUMN "language" TEXT;
