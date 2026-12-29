# Live bus tracking: who sees a bus's location

The Munaxa Driver app turns the driver's own phone into the bus tracker. A child's bus location is
sensitive, so every rule below is enforced by the API, not by the screens.

## Rules

| Rule | Where it is enforced |
| --- | --- |
| A position is stored only during an open trip. Before Start and after End the API refuses it (409) and the phone stops sharing. | `BusTripRepository.addPoints` |
| Only the driver assigned to the bus (`Bus.driverId` = the caller's `Employee`) can start a trip, send its positions, or end it. A driver taken off the bus mid-trip gets 409 on the next upload and the trip ends (`OFFICE`). | `startTrip`, `addPoints`, `endTrip` |
| The driver app needs the `bus:drive` permission (the `BusDriver` role: self-service + `bus:drive` only). | `DriverController` |
| One open trip per bus (partial unique index `BusTrip_one_open_per_bus`, plus a per-bus advisory lock). | migration `20261201140000_bus_trips` |
| A trip nobody ends stops by itself after 3 hours (`TIMEOUT`). Expired trips are closed before any read, and their late points are refused. | `bus-trip.logic.ts` `MAX_TRIP_MS`, `closeExpired` |
| Implausible points are dropped: outside the trip's time window, clock more than 60 s ahead, accuracy worse than 200 m, (0, 0), closer than 3 s to the previous point, or faster than 150 km/h from it. At most 120 points per upload. | `filterPoints`, `TripPointsDto` |
| A parent sees a position only for their own child (`ParentStudent`), only for a bus on the child's route, and only during a trip of the round the child rides (1st, 2nd or both). The response carries no bus id, driver name or driver phone. | `BusTripService.parentView` / `familyView` |
| A student sees only their own bus, under the same rules. | `StudentBusController` |
| The office (`bus:read`) sees every bus live with its driver, and trip paths. `bus:manage` can end a trip a driver forgot. | `BusLiveController` |
| Only `bus:manage` can place a stop on the map (`PATCH /bus/routes/stops/:id/location`, valid latitude and longitude only). | `BusController.setStopLocation` |
| The office's Live buses page (School website, Transport) asks for positions every 10 seconds only while it is open and visible. Its map loads only the map host named at build time (the page's `connect-src`), and its worker only from the site itself (`worker-src 'self'`, copied from MapLibre 6.19.0, which fixes GHSA-jrc7-96c5-q579). | `apps/admin` `fleet/live.tsx`, `next.config.mjs` |
| A forgotten End trip stops by itself: when the bus has not moved more than 250 m for 20 minutes (or the phone sent nothing for 20 minutes) the trip ends (`IDLE`), so a driver's own movements after the run are not shared (review M-2). | `idleAnchor`, `isIdle`, `addPoints`, `closeExpired` |
| A trip never outlives the session that started it: signing out ends it on the server first; a lost session stops the phone sharing at once (review M-1). | mobile `AuthController._stopDriverTrip` |
| When a trip ends, its live position and the bus's last position are cleared; only the 30-day path stays, office only (review L-5). Every end, automatic ones included, is audited. | `BusTripRepository.end` |
| Stored points are deleted after 30 days (when the school next starts a trip). The live position is overwritten with each upload. | `startTrip` retention |
| Each school sees only its own trips and points (row-level security on `BusTrip` and `BusTripPoint`). | migration |
| The whole feature is off unless the school turns on `bus_tracking`. | `FeatureFlagGuard` |
| The whole feature, the Munaxa Driver app included, is off unless the school's plan includes `bus_tracking` (in Control, School Complete), and a school cannot turn it on while its plan leaves it out. | `FeatureFlagGuard` (central, via `MODULE_PLAN_FEATURE`), `PlanFeatureGuard` (`@RequirePlanFeature`), `FeatureFlagService.set` |
| Trip start and end are written to the audit log. | `writeAudit` |
| When the plan stops allowing bus tracking mid-trip, the server refuses positions (403) and the Driver app stops sharing at once and says bus tracking is not available. | mobile `DriverTripController.flush` |

**Rollout of the plan check (school#67).** Control keeps every subscription on the plan version it
bought: ticking Bus tracking on a plan in Control makes a new version, and existing subscriptions
do not get it. So BEFORE an image with this check reaches an environment, for every existing
School subscription that should keep buses (the Testing school included), either use "Change plan"
in Control to move it to the new version that includes Bus tracking, or add a `bus_tracking`
override. Otherwise its buses, Driver app and parents' Bus tab stop, even mid-trip. In local
(DATABASE) mode the seeded Starter plan has no bus tracking (Professional and Enterprise do); a
school with no subscription at all stays permissive. Plan changes take up to about 90 seconds to
apply because of caches.

Tests: `apps/api/src/advanced/bus-trips/bus-trip.logic.spec.ts` (point rules) and
`apps/api/test/bus-trips.e2e-spec.ts` (access rules against PostgreSQL with RLS).

## Home locations, shared stops and directions (owner, 27 Dec 2026)

- **Who sets a home.** The office (`bus:assign` or `bus:manage`), on the student's Transport tab,
  usually with the parent pointing at the map at registration. That point is the anchor. A parent
  may ask to set or move their own child's home from the Parent app, but only within 2 km of the
  anchor (`MAX_PARENT_MOVE_M`); further is refused (`HOME_TOO_FAR`). **Every parent change waits
  for the school** (owner, 29 Dec 2026): it is kept apart (`pendingLat`/`pendingLng`) and drivers
  keep the approved place until the office approves it on the Transport page, where it sees the
  old and new place and the distance between them. Approving makes the new place the anchor;
  refusing keeps the old one (a refused first point is removed). Approve and refuse name the
  change the office looked at (`requestedAt`), so a newer one sent meanwhile is never approved
  unseen (`HOME_CHANGED_AGAIN`; checked in the same transaction as the write, and a waiting
  change can't be decided without naming it, `HOME_REQUEST_UNNAMED`). A parent's first point, with no anchor yet, waits the same way
  (`confirmedAt` null). **Drivers and bus assistants never set or move a home.**
- **Who sees a home.** The office roles (`bus:assign` or `bus:manage`; `bus:read` alone is not
  enough, so a bus assistant or a principal cannot look a child up), the child's own parents
  (`ParentScopeService`), and the driver or assistant of the child's own bus and round, through
  that bus's trip only, for children with no shared stop and only once the office saved or
  accepted the point. Teachers and other parents never see it. The audit log records who changed
  a home, never the coordinates.
- **When a child leaves.** Withdrawing or graduating a child, or deleting the student, deletes
  their home location; the office sets it again if they come back.
- **Shared stops.** The office adds a stop on the Live buses map, places it, and ticks its children.
  Removing a stop keeps its children on the route, picked up at home.
- **Pickup order.** Shared stops keep the office's order; each home is placed after the nearest
  shared stop, or (none placed) in a nearest-neighbour chain (`planStops`).
- **Directions.** Drawn on Munaxa's own map in the Driver app. School asks Amazon Location Service
  (`geo-routes:CalculateRoutes`, same region) for the road path from the bus through the stops
  ahead; only map points are sent, never a name. Off unless `BUS_DIRECTIONS=1`; one path per bus
  every 20 seconds, at most 120 per bus and 2,000 per school a day, counted in the database
  (`RateLimitCounter`) so new trips and restarts give no new allowance; if the count can't be
  read, no path is asked. Only stops of the trip's own
  route are accepted.
- **Your stop is next (owner, 29 Dec 2026).** On an afternoon trip, once every child who rides has
  got on at school, the parents of the children at the next drop-off (the route's morning order
  backwards, as the Driver app shows it) get one notice, so they can watch the bus and meet it;
  the assistant no longer needs to phone. It names only their own child, the bus and their stop.
  Families see the bus and their own stop as dots only: no road line, no other stops.
