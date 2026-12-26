-- Schools run ONE morning trip (every student on the route) and, in the afternoon, a 1st and a
-- 2nd trip. round1Time/round2Time are now the afternoon trips; the morning trip gets its own time.
-- BusTrip.tripRound 0 marks a morning trip. Existing times are left as they are: each school sets
-- the morning time on its routes once.
ALTER TABLE "BusRoute" ADD COLUMN "morningTime" TEXT;
