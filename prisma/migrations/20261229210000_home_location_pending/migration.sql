-- A parent's home change waits for the school (owner, 29 Dec 2026). Drivers keep the approved
-- place (lat/lng) until the office approves the waiting one.
ALTER TABLE "StudentHomeLocation" ADD COLUMN "pendingLat" DOUBLE PRECISION;
ALTER TABLE "StudentHomeLocation" ADD COLUMN "pendingLng" DOUBLE PRECISION;
