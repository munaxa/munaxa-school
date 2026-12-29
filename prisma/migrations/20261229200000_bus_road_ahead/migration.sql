-- The Driver app's last road path on the open trip, for the Parent and Student apps' bus map.
-- Cleared when the trip ends; nothing is kept after it.
ALTER TABLE "BusTrip" ADD COLUMN "roadAhead" JSONB;
ALTER TABLE "BusTrip" ADD COLUMN "roadAheadAt" TIMESTAMPTZ(6);
