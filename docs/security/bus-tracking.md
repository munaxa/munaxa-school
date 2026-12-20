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
