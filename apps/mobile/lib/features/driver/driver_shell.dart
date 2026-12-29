import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:intl/intl.dart';
import 'package:wakelock_plus/wakelock_plus.dart';

import '../../data/bus/bus_api.dart';
import '../../l10n/formats.dart';
import '../../l10n/strings.dart';
import '../auth/auth_controller.dart';
import '../auth/staff_sign_in_controller.dart';
import '../bus/bus_map.dart';
import '../settings/app_lock_widgets.dart';
import '../settings/locale_controller.dart';
import '../settings/two_step_screen.dart';
import 'driver_directions.dart';
import 'driver_marks_controller.dart';
import 'driver_students.dart';
import 'driver_trip_controller.dart';
import 'driver_ui.dart';
import 'location_source.dart';

/// The bus the driver picked when more than one is theirs.
final driverBusIdProvider = StateProvider<String?>((ref) => null);

/// The Munaxa Driver app: Trip, Route and You in a floating glass bar (owner, 26 Dec 2026).
/// Schools run one morning trip and two afternoon trips (1st and 2nd).
class DriverShell extends ConsumerStatefulWidget {
  const DriverShell({super.key, this.now});

  /// Fixed clock for tests and screenshots; null uses the real time.
  final DateTime? now;

  @override
  ConsumerState<DriverShell> createState() => _DriverShellState();
}

class _DriverShellState extends ConsumerState<DriverShell> {
  int _index = 0;

  // The screen stays on while the Driver app is open (owner, 27 Dec 2026), so the driver can glance
  // at the trip and the next stop without unlocking the phone. Android and iOS let the screen
  // sleep again by themselves when the app goes to the background. Where no plugin answers (tests),
  // nothing happens.
  @override
  void initState() {
    super.initState();
    unawaited(WakelockPlus.enable().catchError((Object _) {}));
  }

  @override
  void dispose() {
    unawaited(WakelockPlus.disable().catchError((Object _) {}));
    super.dispose();
  }

  static const _tabs = [
    (
      key: 'driver.tab.trip',
      icon: Icons.directions_bus_outlined,
      selected: Icons.directions_bus_rounded,
    ),
    (key: 'driver.tab.route', icon: Icons.route_outlined, selected: Icons.route_rounded),
    (key: 'driver.tab.you', icon: Icons.account_circle_outlined, selected: Icons.account_circle),
  ];

  @override
  Widget build(BuildContext context) {
    final s = ref.watch(stringsProvider);
    return Scaffold(
      extendBody: true,
      body: IndexedStack(
        index: _index,
        children: [
          DriverTripTab(now: widget.now),
          DriverRouteTab(now: widget.now),
          const DriverYouTab(),
        ],
      ),
      bottomNavigationBar: DriverGlassTabBar(
        index: _index,
        onSelect: (i) => setState(() => _index = i),
        items: [for (final t in _tabs) (label: s.t(t.key), icon: t.icon, selected: t.selected)],
      ),
    );
  }
}

// --- Shared helpers -----------------------------------------------------------------------------

/// The bus this driver is working with: the trip's, the picked one, or their only bus.
DriverBus? currentBus(DriverHome home, DriverTripState trip, String? picked) {
  final id = trip.busId ?? picked;
  for (final b in home.buses) {
    if (b.id == id) return b;
  }
  return home.buses.length == 1 ? home.buses.first : null;
}

/// The trips this bus can run: the morning trip, then the afternoon trip(s) it serves.
List<int> tripsOf(DriverBus bus) => [
  morningTrip,
  if (bus.tripRound == null || bus.tripRound == 1) 1,
  if (bus.tripRound == null || bus.tripRound == 2) 2,
];

/// Before noon the morning trip comes first; after noon the first afternoon trip.
int defaultTrip(DriverBus bus, DateTime now) {
  if (now.hour < 12) return morningTrip;
  return tripsOf(bus).firstWhere((r) => r != morningTrip, orElse: () => morningTrip);
}

String? tripTime(DriverBus bus, int round) => switch (round) {
  morningTrip => bus.morningTime,
  1 => bus.round1Time,
  _ => bus.round2Time,
};

String tripName(AppStrings s, int? round) => switch (round) {
  morningTrip => s.t('driver.morningTrip'),
  1 => s.t('driver.afternoonTrip1'),
  2 => s.t('driver.afternoonTrip2'),
  _ => s.t('driver.yourBus'),
};

String busLine(DriverBus bus) =>
    [bus.name, if (bus.label != null && bus.label!.isNotEmpty) bus.plateNumber].join(' · ');

List<MapPoint> located(List<BusStopInfo> stops) => [
  for (final st in stops)
    if (st.hasLocation) MapPoint(st.lat!, st.lng!),
];

/// The stops of a trip: pickups in order in the morning (with their times); in the afternoon
/// the bus leaves school, so the drop-offs come in the opposite order (no times are kept).
Widget stopsFor(AppStrings s, DriverBus bus, int round) {
  final morning = round == morningTrip;
  final list = morning ? bus.stops : bus.stops.reversed.toList();
  return Column(
    crossAxisAlignment: CrossAxisAlignment.stretch,
    children: [
      DriverSection(
        morning ? s.t('driver.pickups') : s.t('driver.dropoffs'),
        note: s.f('driver.stops', {'n': '${bus.stops.length}'}),
      ),
      DriverGroup(
        children: [
          for (var i = 0; i < list.length; i++)
            DriverStopRow(
              number: i + 1,
              name: stopLabel(s, list[i]),
              time: morning ? list[i].pickupTime : null,
            ),
        ],
      ),
    ],
  );
}

class _MapCard extends ConsumerWidget {
  const _MapCard({required this.stops, this.me, this.heading, this.directions});

  final List<MapPoint> stops;
  final MapPoint? me;
  final double? heading;

  /// The road path to the stops ahead (on a trip), with the next stop's distance and time.
  final DriverDirectionsState? directions;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final mapBuilder = ref.watch(busMapBuilderProvider);
    final s = ref.watch(stringsProvider);
    final fmt = ref.watch(formatsProvider);
    final theme = Theme.of(context);
    final next = directions?.next;
    final path = directions?.path ?? const <MapPoint>[];
    String? line;
    if (next != null) {
      final m = next.distanceMetres;
      final d = m >= 1000
          ? s.f('bus.km', {'n': fmt.decimal1(m / 1000)})
          : s.f('bus.m', {'n': fmt.number((m / 50).round() * 50)});
      final mins = (next.durationSeconds / 60).ceil().clamp(1, 999);
      line = s.f('driver.directionsNext', {'d': d, 'n': fmt.number(mins)});
    }
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        if (line != null)
          Padding(
            padding: const EdgeInsets.only(bottom: 8),
            child: Row(
              children: [
                Icon(Icons.turn_right_rounded, color: theme.colorScheme.primary),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(
                    line,
                    style: theme.textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w600),
                  ),
                ),
              ],
            ),
          ),
        ClipRRect(
          borderRadius: BorderRadius.circular(22),
          child: SizedBox(
            height: path.isEmpty ? 200 : 300,
            child: mapBuilder(
              context,
              BusMapData(
                stops: stops,
                bus: me,
                busHeading: heading,
                path: path,
                recentreLabel: s.t('driver.recentre'),
              ),
            ),
          ),
        ),
      ],
    );
  }
}

class _Privacy extends ConsumerWidget {
  const _Privacy();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(stringsProvider);
    final theme = Theme.of(context);
    final colour = theme.colorScheme.onSurfaceVariant;
    return Padding(
      padding: const EdgeInsets.fromLTRB(6, 14, 6, 0),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Icon(Icons.lock_outline_rounded, size: 16, color: colour),
          const SizedBox(width: 8),
          Expanded(
            child: Text(
              s.t('driver.privacy'),
              style: theme.textTheme.bodySmall?.copyWith(color: colour),
            ),
          ),
        ],
      ),
    );
  }
}

/// A page with a simple teal top and one message in the panel (loading, errors, no bus).
class _MessagePage extends ConsumerWidget {
  const _MessagePage({required this.title, this.icon, this.message, this.body, this.action});

  final String title;
  final IconData? icon;
  final String? message;
  final String? body;
  final Widget? action;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final theme = Theme.of(context);
    return DriverPage(
      heroHeight: 64,
      hero: DriverTitle(title),
      onRefresh: () async => ref.invalidate(driverHomeProvider),
      children: [
        const SizedBox(height: 40),
        if (icon == null && message == null)
          const Center(child: CircularProgressIndicator())
        else ...[
          if (icon != null) Icon(icon, size: 56, color: theme.colorScheme.primary),
          const SizedBox(height: 16),
          if (message != null)
            Text(message!, textAlign: TextAlign.center, style: theme.textTheme.titleMedium),
          if (body != null) ...[
            const SizedBox(height: 8),
            Text(body!, textAlign: TextAlign.center, style: theme.textTheme.bodyMedium),
          ],
          if (action != null) ...[const SizedBox(height: 16), Center(child: action!)],
        ],
      ],
    );
  }
}

/// Loading, errors and "no bus" in one place, for the Trip and Route tabs.
Widget? _homeProblem(AsyncValue<DriverHome> home, AppStrings s, WidgetRef ref) {
  return home.when(
    loading: () => const _MessagePage(title: 'Munaxa Driver'),
    error: (e, _) => _MessagePage(
      title: 'Munaxa Driver',
      icon: e is BusTrackingUnavailable ? Icons.directions_bus_outlined : Icons.cloud_off_outlined,
      message: e is BusTrackingUnavailable ? s.t('bus.unavailable') : s.t('common.loadError'),
      action: FilledButton.tonal(
        onPressed: () => ref.invalidate(driverHomeProvider),
        child: Text(s.t('common.retry')),
      ),
    ),
    data: (data) => data.buses.isEmpty
        ? _MessagePage(
            title: 'Munaxa Driver',
            icon: Icons.directions_bus_outlined,
            message: s.t('driver.noBus'),
            body: s.t('driver.noBusHint'),
          )
        : null,
  );
}

// --- Trip ---------------------------------------------------------------------------------------

class DriverTripTab extends ConsumerStatefulWidget {
  const DriverTripTab({super.key, this.now});

  final DateTime? now;

  @override
  ConsumerState<DriverTripTab> createState() => _DriverTripTabState();
}

class _DriverTripTabState extends ConsumerState<DriverTripTab> {
  int? _round;
  Timer? _tick;

  @override
  void initState() {
    super.initState();
    if (widget.now == null) {
      _tick = Timer.periodic(const Duration(seconds: 1), (_) {
        if (mounted && ref.read(driverTripProvider).onTrip) setState(() {});
      });
    }
  }

  @override
  void dispose() {
    _tick?.cancel();
    _waitTimer?.cancel();
    super.dispose();
  }

  DateTime get _now => widget.now ?? DateTime.now();

  @override
  Widget build(BuildContext context) {
    final s = ref.watch(stringsProvider);
    final homeAsync = ref.watch(driverHomeProvider);
    final trip = ref.watch(driverTripProvider);
    final problem = _homeProblem(homeAsync, s, ref);
    if (problem != null) return problem;
    final home = homeAsync.requireValue;
    final bus = currentBus(home, trip, ref.watch(driverBusIdProvider));
    if (bus == null) return _BusChooser(buses: home.buses, now: _now);
    // The bus assistant follows whoever drives: no Start or End trip on their phone.
    if (bus.isAssistant) {
      _follow(bus.trip?.id);
      return bus.trip == null ? _waitForDriver(s, bus) : _assistant(s, bus);
    }
    _follow(trip.tripId);
    return trip.onTrip ? _onTrip(s, bus, trip) : _ready(s, home, bus, trip);
  }

  String? _following;

  /// Load (and keep fresh) the children of the open trip, or let go when it ends.
  void _follow(String? tripId) {
    if (tripId == _following) return;
    _following = tripId;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      final marks = ref.read(driverMarksProvider.notifier);
      tripId == null ? marks.clear() : marks.follow(tripId);
      if (tripId == null) ref.read(driverDirectionsProvider.notifier).clear();
    });
  }

  /// The assistant's phone before the driver starts: it looks again every 20 seconds.
  Widget _waitForDriver(AppStrings s, DriverBus bus) {
    _waitTimer ??= Timer.periodic(DriverMarksController.refreshEvery, (_) {
      if (mounted) ref.invalidate(driverHomeProvider);
    });
    final driver = bus.driverName(s.lang) ?? s.t('students.theDriver');
    return _MessagePage(
      title: s.t('students.assistantRole'),
      icon: Icons.hourglass_top_rounded,
      message: s.f('students.waitDriver', {'name': driver}),
      body:
          '${[busLine(bus), if (bus.routeName != null) bus.routeName!].join(' · ')}\n'
          '${s.t('students.waitDriverBody')}',
    );
  }

  Timer? _waitTimer;

  /// The top of an open trip: how many children are on the bus.
  Widget _countHero(AppStrings s, String eyebrow, Widget chip) {
    final theme = Theme.of(context);
    final fmt = ref.watch(formatsProvider);
    final count = busCount(ref.watch(driverMarksProvider).riders);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        DriverEyebrow(eyebrow),
        const SizedBox(height: 4),
        Text(
          s.t('students.onBus'),
          style: theme.textTheme.titleMedium?.copyWith(color: Colors.white.withValues(alpha: 0.9)),
        ),
        Row(
          crossAxisAlignment: CrossAxisAlignment.baseline,
          textBaseline: TextBaseline.alphabetic,
          children: [
            Text(
              fmt.number(count.on),
              style: theme.textTheme.displayMedium?.copyWith(
                color: Colors.white,
                fontWeight: FontWeight.w700,
                letterSpacing: -1.5,
                height: 1.05,
              ),
            ),
            const SizedBox(width: 6),
            Text(
              s.f('students.ofN', {'n': fmt.number(count.of)}),
              style: theme.textTheme.titleLarge?.copyWith(
                color: Colors.white.withValues(alpha: 0.8),
                fontWeight: FontWeight.w600,
              ),
            ),
          ],
        ),
        const SizedBox(height: 10),
        chip,
      ],
    );
  }

  /// The bus assistant's phone during a trip: the same big tiles, no Start or End.
  Widget _assistant(AppStrings s, DriverBus bus) {
    final open = bus.trip!;
    final round = open.tripRound;
    final driver = bus.driverName(s.lang) ?? s.t('students.theDriver');
    final started = DateFormat.jm(s.lang).format(open.startedAt.toLocal());
    return DriverPage(
      heroHeight: 160,
      hero: _countHero(
        s,
        [tripName(s, round), bus.name, s.t('students.assistantRole')].join(' · '),
        DriverStatusChip(text: s.f('students.driverStarted', {'name': driver, 't': started})),
      ),
      onRefresh: () async {
        ref.invalidate(driverHomeProvider);
        await ref.read(driverMarksProvider.notifier).refresh();
      },
      children: [
        DriverStopCard(round: round),
        const DriverRiderList(canMark: true),
        const _Privacy(),
      ],
    );
  }

  Widget _notice(DriverTripState trip) {
    final controller = ref.read(driverTripProvider.notifier);
    return _NoticeCard(
      notice: trip.notice,
      onDismiss: controller.dismissNotice,
      onSettings: () => ref.read(locationSourceProvider).openSettings(),
    );
  }

  Widget _ready(AppStrings s, DriverHome home, DriverBus bus, DriverTripState trip) {
    final lang = s.lang;
    final controller = ref.read(driverTripProvider.notifier);
    final open = bus.trip;
    final trips = tripsOf(bus);
    var round = open?.tripRound ?? _round ?? defaultTrip(bus, _now);
    if (open == null && !trips.contains(round)) round = trips.first;
    final morning = round == morningTrip;
    final time = tripTime(bus, round);
    final firstPickup = bus.stops.where((st) => st.pickupTime != null).firstOrNull?.pickupTime;
    final line = [
      tripName(s, round),
      if (morning) s.f('driver.stops', {'n': '${bus.stops.length}'}),
      if (morning && firstPickup != null) s.f('driver.firstPickup', {'t': firstPickup}),
      if (!morning && time != null) s.f('driver.leavesSchool', {'t': time}),
    ].join(' · ');
    final greeting = _now.hour < 12 ? 'driver.goodMorning' : 'driver.goodAfternoon';
    final canPick = open == null && !trip.busy;
    final afternoon = trips.where((r) => r != morningTrip).toList();

    final hero = Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        DriverEyebrow(DateFormat.MMMMEEEEd(lang).format(_now)),
        DriverTitle(s.f(greeting, {'name': home.firstName(lang)})),
        const SizedBox(height: 10),
        Row(
          crossAxisAlignment: CrossAxisAlignment.end,
          children: [
            SizedBox(
              width: 100,
              child: DriverTripPill(
                label: s.t('driver.morning'),
                time: bus.morningTime,
                selected: morning,
                onTap: canPick ? () => setState(() => _round = morningTrip) : null,
              ),
            ),
            if (afternoon.isNotEmpty) ...[
              const SizedBox(width: 8),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Padding(
                      padding: const EdgeInsetsDirectional.only(start: 4, bottom: 4),
                      child: Text(
                        s.t('driver.afternoon'),
                        style: Theme.of(context).textTheme.labelMedium?.copyWith(
                          color: Colors.white.withValues(alpha: 0.72),
                        ),
                      ),
                    ),
                    DecoratedBox(
                      decoration: BoxDecoration(
                        color: Colors.white.withValues(alpha: 0.08),
                        borderRadius: BorderRadius.circular(17),
                      ),
                      child: Padding(
                        padding: const EdgeInsets.all(4),
                        child: Row(
                          children: [
                            for (var i = 0; i < afternoon.length; i++) ...[
                              if (i > 0) const SizedBox(width: 6),
                              Expanded(
                                child: DriverTripPill(
                                  label: s.t(afternoon[i] == 1 ? 'driver.trip1' : 'driver.trip2'),
                                  time: tripTime(bus, afternoon[i]),
                                  selected: round == afternoon[i],
                                  onTap: canPick
                                      ? () => setState(() => _round = afternoon[i])
                                      : null,
                                ),
                              ),
                            ],
                          ],
                        ),
                      ),
                    ),
                  ],
                ),
              ),
            ],
          ],
        ),
      ],
    );

    final theme = Theme.of(context);
    return DriverPage(
      heroHeight: 170,
      hero: hero,
      onRefresh: () async => ref.invalidate(driverHomeProvider),
      children: [
        if (trip.notice != DriverNotice.none) _notice(trip),
        DriverLeadCard(
          eyebrow: busLine(bus),
          title: bus.routeName ?? bus.name,
          line: line,
          button: DriverBigButton(
            label: trip.busy
                ? s.t('driver.starting')
                : open != null
                ? s.t('driver.continue')
                : s.t('driver.start'),
            icon: Icons.play_arrow_rounded,
            background: DriverColors.dark(context) ? const Color(0xFFEEF4F4) : Colors.white,
            foreground: DriverColors.deep,
            onPressed: trip.busy || bus.busyWithOtherDriver
                ? null
                : () => controller.start(bus.id, tripRound: round),
          ),
        ),
        if (open != null) ...[
          const SizedBox(height: 12),
          Text(s.t('driver.openTrip'), style: theme.textTheme.bodyLarge),
        ],
        if (bus.busyWithOtherDriver) ...[
          const SizedBox(height: 12),
          Text(
            s.t('driver.busy'),
            style: theme.textTheme.bodyLarge?.copyWith(color: theme.colorScheme.error),
          ),
        ],
        if (bus.stops.isNotEmpty) stopsFor(s, bus, round),
        const _Privacy(),
      ],
    );
  }

  Widget _onTrip(AppStrings s, DriverBus bus, DriverTripState trip) {
    final fmt = ref.watch(formatsProvider);
    final now = _now;
    final round = trip.tripRound ?? bus.trip?.tripRound;
    final offline =
        trip.pending > 1 &&
        (trip.lastSentAt == null || now.difference(trip.lastSentAt!) > const Duration(seconds: 30));
    final elapsed = now.difference(trip.startedAt ?? now);
    final h = elapsed.inHours, m = elapsed.inMinutes % 60;
    final big = h > 0 ? '${fmt.number(h)}:${NumberFormat('00', s.lang).format(m)}' : fmt.number(m);
    final unit = h > 0 ? s.t('driver.hourUnit') : s.t('driver.minUnit');
    final status = trip.lastFixAt == null
        ? s.t('driver.waitingGps')
        : offline
        ? s.f('driver.noSignal', {'n': fmt.number(trip.pending)})
        : s.f('driver.sharingSent', {
            'n': fmt.number(now.difference(trip.lastSentAt ?? now).inSeconds.clamp(0, 999)),
          });
    final theme = Theme.of(context);
    final fix = trip.lastFix;
    final stops = located(bus.stops);
    final marks = ref.watch(driverMarksProvider);
    final hasList = marks.loaded && marks.riders.isNotEmpty;
    final iMark = hasList ? marks.canMark : bus.iMark;
    final stage = riderStage(marks.riders, round ?? marks.tripRound, const {});
    final directions = ref.watch(driverDirectionsProvider);
    final tripId = trip.tripId;
    if (tripId != null && fix != null && hasList) {
      final ahead = stopsAhead(marks.riders, round ?? marks.tripRound, const {});
      final at = MapPoint(fix.lat, fix.lng);
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (!mounted) return;
        ref.read(driverDirectionsProvider.notifier).update(tripId: tripId, at: at, ahead: ahead);
      });
    }
    // End trip stays out of the way while a stop's children are on the card (round 3 picture).
    final atStop =
        hasList &&
        iMark &&
        const {StageKind.pickup, StageKind.dropoff, StageKind.schoolBoarding}.contains(stage.kind);
    final eyebrow = [
      tripName(s, round),
      bus.name,
      if (bus.routeName != null) bus.routeName!,
    ].join(' · ');
    final chip = DriverStatusChip(text: status, warn: offline || trip.lastFixAt == null);
    final endButton = DriverBigButton(
      label: trip.busy ? s.t('driver.ending') : s.t('driver.end'),
      icon: Icons.stop_rounded,
      background: DriverColors.endColour(context),
      foreground: Colors.white,
      shadow: true,
      onPressed: trip.busy ? null : () => _confirmEnd(context, s),
    );

    if (hasList) {
      return DriverPage(
        heroHeight: 160,
        hero: _countHero(s, eyebrow, chip),
        action: atStop ? null : endButton,
        onRefresh: () => ref.read(driverMarksProvider.notifier).refresh(),
        children: [
          if (trip.notice != DriverNotice.none) _notice(trip),
          if (iMark)
            DriverStopCard(round: round)
          else
            DriverAssistantNote(name: bus.assistantName(s.lang)),
          DriverRiderList(canMark: iMark),
          if (atStop) ...[
            const SizedBox(height: 20),
            Center(
              child: TextButton.icon(
                style: TextButton.styleFrom(foregroundColor: DriverColors.endColour(context)),
                onPressed: trip.busy ? null : () => _confirmEnd(context, s),
                icon: const Icon(Icons.stop_rounded),
                label: Text(s.t('driver.end')),
              ),
            ),
          ],
          if (stops.isNotEmpty || fix != null) ...[
            const SizedBox(height: 20),
            _MapCard(
              stops: stops,
              me: fix == null ? null : MapPoint(fix.lat, fix.lng),
              heading: fix?.heading,
              directions: directions.tripId == tripId ? directions : null,
            ),
          ],
          const _Privacy(),
        ],
      );
    }

    final hero = Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        DriverEyebrow(
          [tripName(s, round), bus.name, if (bus.routeName != null) bus.routeName!].join(' · '),
        ),
        const SizedBox(height: 4),
        Text(
          s.t('driver.onTripLabel'),
          style: theme.textTheme.titleMedium?.copyWith(color: Colors.white.withValues(alpha: 0.9)),
        ),
        Row(
          crossAxisAlignment: CrossAxisAlignment.baseline,
          textBaseline: TextBaseline.alphabetic,
          children: [
            Text(
              big,
              style: theme.textTheme.displayMedium?.copyWith(
                color: Colors.white,
                fontWeight: FontWeight.w700,
                letterSpacing: -1.5,
                height: 1.05,
              ),
            ),
            const SizedBox(width: 6),
            Text(
              unit,
              style: theme.textTheme.titleLarge?.copyWith(
                color: Colors.white.withValues(alpha: 0.8),
                fontWeight: FontWeight.w600,
              ),
            ),
          ],
        ),
        const SizedBox(height: 10),
        DriverStatusChip(text: status, warn: offline || trip.lastFixAt == null),
      ],
    );

    return DriverPage(
      heroHeight: 160,
      hero: hero,
      action: DriverBigButton(
        label: trip.busy ? s.t('driver.ending') : s.t('driver.end'),
        icon: Icons.stop_rounded,
        background: DriverColors.endColour(context),
        foreground: Colors.white,
        shadow: true,
        onPressed: trip.busy ? null : () => _confirmEnd(context, s),
      ),
      children: [
        if (trip.notice != DriverNotice.none) _notice(trip),
        if (stops.isNotEmpty || fix != null)
          _MapCard(
            stops: stops,
            me: fix == null ? null : MapPoint(fix.lat, fix.lng),
            heading: fix?.heading,
          ),
        if (bus.stops.isNotEmpty) stopsFor(s, bus, round ?? morningTrip),
        const _Privacy(),
      ],
    );
  }

  Future<void> _confirmEnd(BuildContext context, AppStrings s) async {
    final ok = await showModalBottomSheet<bool>(
      context: context,
      showDragHandle: true,
      useSafeArea: true,
      builder: (context) {
        final theme = Theme.of(context);
        return Padding(
          padding: const EdgeInsets.fromLTRB(22, 0, 22, 24),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Text(
                s.t('driver.endConfirmTitle'),
                style: theme.textTheme.headlineSmall?.copyWith(fontWeight: FontWeight.w700),
              ),
              const SizedBox(height: 8),
              Text(
                s.t('driver.endConfirmBody'),
                textAlign: TextAlign.center,
                style: theme.textTheme.bodyLarge?.copyWith(
                  color: theme.colorScheme.onSurfaceVariant,
                ),
              ),
              const SizedBox(height: 20),
              DriverBigButton(
                label: s.t('driver.end'),
                icon: Icons.stop_rounded,
                background: DriverColors.endColour(context),
                foreground: Colors.white,
                onPressed: () => Navigator.pop(context, true),
              ),
              const SizedBox(height: 10),
              SizedBox(
                width: double.infinity,
                height: 60,
                child: TextButton(
                  style: TextButton.styleFrom(
                    backgroundColor: theme.colorScheme.onSurface.withValues(alpha: 0.08),
                    shape: const StadiumBorder(),
                    textStyle: theme.textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w700),
                  ),
                  onPressed: () => Navigator.pop(context, false),
                  child: Text(s.t('driver.cancel')),
                ),
              ),
            ],
          ),
        );
      },
    );
    if (ok == true) {
      // Send the last taps first ("All got off at school" just before ending).
      await ref.read(driverMarksProvider.notifier).flushNow();
      await ref.read(driverTripProvider.notifier).end();
      ref.invalidate(driverHomeProvider);
    }
  }
}

class _BusChooser extends ConsumerWidget {
  const _BusChooser({required this.buses, required this.now});

  final List<DriverBus> buses;
  final DateTime now;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(stringsProvider);
    final fmt = ref.watch(formatsProvider);
    final theme = Theme.of(context);
    final scheme = theme.colorScheme;
    return DriverPage(
      heroHeight: 120,
      hero: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          DriverEyebrow(DateFormat.MMMMEEEEd(s.lang).format(now)),
          DriverTitle(s.t('driver.chooseBus')),
          const SizedBox(height: 10),
          DriverStatusChip(
            text: s.f('driver.busesToday', {'n': fmt.number(buses.length)}),
            dot: false,
          ),
        ],
      ),
      onRefresh: () async => ref.invalidate(driverHomeProvider),
      children: [
        for (final b in buses)
          Padding(
            padding: const EdgeInsets.only(bottom: 12),
            child: Material(
              color: DriverColors.card(context),
              borderRadius: BorderRadius.circular(22),
              clipBehavior: Clip.antiAlias,
              child: InkWell(
                onTap: () => ref.read(driverBusIdProvider.notifier).state = b.id,
                child: Padding(
                  padding: const EdgeInsets.all(16),
                  child: Row(
                    children: [
                      Container(
                        width: 56,
                        height: 56,
                        decoration: BoxDecoration(
                          color: scheme.primary.withValues(alpha: 0.12),
                          borderRadius: BorderRadius.circular(16),
                        ),
                        child: Icon(Icons.directions_bus_rounded, size: 30, color: scheme.primary),
                      ),
                      const SizedBox(width: 14),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              b.name,
                              style: theme.textTheme.titleLarge?.copyWith(
                                fontWeight: FontWeight.w700,
                              ),
                            ),
                            Text(
                              [
                                if (b.label != null && b.label!.isNotEmpty) b.plateNumber,
                                if (b.routeName != null) b.routeName!,
                                s.f('driver.stops', {'n': '${b.stops.length}'}),
                              ].join(' · '),
                              style: theme.textTheme.bodyMedium?.copyWith(
                                color: scheme.onSurfaceVariant,
                              ),
                            ),
                            if (b.busyWithOtherDriver)
                              Text(
                                s.t('driver.busyShort'),
                                style: theme.textTheme.bodyMedium?.copyWith(
                                  color: scheme.error,
                                  fontWeight: FontWeight.w600,
                                ),
                              ),
                          ],
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ),
          ),
      ],
    );
  }
}

// --- Route --------------------------------------------------------------------------------------

class DriverRouteTab extends ConsumerStatefulWidget {
  const DriverRouteTab({super.key, this.now});

  final DateTime? now;

  @override
  ConsumerState<DriverRouteTab> createState() => _DriverRouteTabState();
}

class _DriverRouteTabState extends ConsumerState<DriverRouteTab> {
  int? _round;

  @override
  Widget build(BuildContext context) {
    final s = ref.watch(stringsProvider);
    final fmt = ref.watch(formatsProvider);
    final homeAsync = ref.watch(driverHomeProvider);
    final trip = ref.watch(driverTripProvider);
    final problem = _homeProblem(homeAsync, s, ref);
    if (problem != null) return problem;
    final home = homeAsync.requireValue;
    final bus = currentBus(home, trip, ref.watch(driverBusIdProvider));
    if (bus == null) return _BusChooser(buses: home.buses, now: widget.now ?? DateTime.now());
    final trips = tripsOf(bus);
    var round = _round ?? defaultTrip(bus, widget.now ?? DateTime.now());
    if (!trips.contains(round)) round = trips.first;

    String label(int r) => switch (r) {
      morningTrip => s.t('driver.morning'),
      1 => s.t('driver.trip1'),
      _ => s.t('driver.trip2'),
    };
    final time = tripTime(bus, round);

    return DriverPage(
      heroHeight: 120,
      hero: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          DriverEyebrow(busLine(bus)),
          DriverTitle(bus.routeName ?? bus.name),
          const SizedBox(height: 10),
          DriverStatusChip(
            text: s.f('driver.tripsADay', {
              'n': fmt.number(bus.stops.length),
              't': fmt.number(trips.length),
            }),
            dot: false,
          ),
        ],
      ),
      onRefresh: () async => ref.invalidate(driverHomeProvider),
      children: [
        SegmentedButton<int>(
          showSelectedIcon: false,
          style: SegmentedButton.styleFrom(minimumSize: const Size.fromHeight(44)),
          segments: [
            for (final r in trips)
              ButtonSegment(
                value: r,
                label: Text(label(r), maxLines: 1, overflow: TextOverflow.ellipsis),
              ),
          ],
          selected: {round},
          onSelectionChanged: (v) => setState(() => _round = v.first),
        ),
        Padding(
          padding: const EdgeInsets.fromLTRB(4, 10, 4, 12),
          child: Text(
            [tripName(s, round), if (time != null && time.isNotEmpty) time].join(' · '),
            style: Theme.of(
              context,
            ).textTheme.bodyMedium?.copyWith(color: Theme.of(context).colorScheme.onSurfaceVariant),
          ),
        ),
        if (located(bus.stops).isNotEmpty) _MapCard(stops: located(bus.stops)),
        if (bus.stops.isNotEmpty) stopsFor(s, bus, round),
      ],
    );
  }
}

// --- You ----------------------------------------------------------------------------------------

class DriverYouTab extends ConsumerWidget {
  const DriverYouTab({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(stringsProvider);
    final theme = Theme.of(context);
    final home = ref.watch(driverHomeProvider).valueOrNull;
    final trip = ref.watch(driverTripProvider);
    final lang = s.lang;
    final first = home == null ? '' : home.firstName(lang);
    final last = home == null ? '' : (lang == 'ar' ? home.lastNameAr : home.lastNameEn);
    final name = '$first $last'.trim();
    final initials = [
      if (first.isNotEmpty) first.characters.first,
      if (last.isNotEmpty) last.characters.first,
    ].join().toUpperCase();
    final isAr = ref.watch(localeProvider).languageCode == 'ar';

    return DriverPage(
      heroHeight: 64,
      hero: DriverTitle(s.t('driver.tab.you')),
      children: [
        if (name.isNotEmpty)
          Material(
            color: DriverColors.card(context),
            borderRadius: BorderRadius.circular(22),
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Row(
                children: [
                  CircleAvatar(
                    radius: 29,
                    backgroundColor: DriverColors.mid,
                    child: Text(
                      initials,
                      style: theme.textTheme.titleLarge?.copyWith(
                        color: Colors.white,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                  ),
                  const SizedBox(width: 14),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          name,
                          style: theme.textTheme.titleLarge?.copyWith(fontWeight: FontWeight.w600),
                        ),
                        Text(
                          s.t('driver.role'),
                          style: theme.textTheme.bodyMedium?.copyWith(
                            color: theme.colorScheme.onSurfaceVariant,
                          ),
                        ),
                      ],
                    ),
                  ),
                ],
              ),
            ),
          ),
        if (home != null && home.buses.isNotEmpty) ...[
          DriverSection(s.t('driver.myBus')),
          DriverGroup(
            children: [
              for (final b in home.buses)
                DriverRow(
                  icon: Icons.directions_bus_rounded,
                  iconColour: DriverColors.mid,
                  title: b.name,
                  subtitle: [
                    if (b.label != null && b.label!.isNotEmpty) b.plateNumber,
                    if (b.routeName != null) b.routeName!,
                  ].join(' · '),
                ),
            ],
          ),
        ],
        DriverSection(s.t('driver.settings')),
        DriverGroup(
          children: [
            DriverRow(
              icon: Icons.language_rounded,
              iconColour: const Color(0xFF0062CE),
              title: s.t('driver.language'),
              value: isAr ? 'العربية' : 'English',
              onTap: () => ref.read(localeProvider.notifier).toggle(),
            ),
            const AppLockTile(),
            if (ref.read(identityFormProvider) != null)
              DriverRow(
                icon: Icons.key_rounded,
                iconColour: const Color(0xFF248A3D),
                title: s.t('twoStep.title'),
                onTap: () => Navigator.of(
                  context,
                ).push(MaterialPageRoute<void>(builder: (_) => const TwoStepScreen())),
              ),
          ],
        ),
        const SizedBox(height: 22),
        DriverGroup(
          children: [
            InkWell(
              // Signing out mid-trip would stop sharing the bus by accident.
              onTap: trip.onTrip ? null : () => ref.read(authControllerProvider.notifier).logout(),
              child: Padding(
                padding: const EdgeInsets.symmetric(vertical: 14, horizontal: 16),
                child: Column(
                  children: [
                    Text(
                      s.t('common.signOut'),
                      style: theme.textTheme.bodyLarge?.copyWith(
                        color: trip.onTrip
                            ? theme.colorScheme.onSurfaceVariant.withValues(alpha: 0.5)
                            : DriverColors.endColour(context),
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                    if (trip.onTrip)
                      Text(
                        s.t('driver.signOutAfterTrip'),
                        style: theme.textTheme.bodySmall?.copyWith(
                          color: theme.colorScheme.onSurfaceVariant,
                        ),
                      ),
                  ],
                ),
              ),
            ),
          ],
        ),
      ],
    );
  }
}

// --- Notices ------------------------------------------------------------------------------------

class _NoticeCard extends ConsumerWidget {
  const _NoticeCard({required this.notice, required this.onDismiss, required this.onSettings});

  final DriverNotice notice;
  final VoidCallback onDismiss;
  final VoidCallback onSettings;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(stringsProvider);
    final theme = Theme.of(context);
    final (String title, String? body, bool settings) = switch (notice) {
      DriverNotice.permissionDenied => (
        s.t('driver.permissionTitle'),
        s.t('driver.permissionBody'),
        false,
      ),
      DriverNotice.permissionForever => (s.t('driver.permissionDenied'), null, true),
      DriverNotice.locationOff => (s.t('driver.locationOff'), null, true),
      DriverNotice.startFailed => (s.t('driver.startFailed'), null, false),
      DriverNotice.endedByServer => (s.t('driver.endedByServer'), null, false),
      DriverNotice.busy => (s.t('driver.busy'), null, false),
      DriverNotice.unavailable => (s.t('driver.unavailable'), null, false),
      DriverNotice.none => ('', null, false),
    };
    return Card(
      color: theme.colorScheme.errorContainer,
      elevation: 0,
      margin: const EdgeInsets.only(bottom: 16),
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(18)),
      child: Padding(
        padding: const EdgeInsetsDirectional.fromSTEB(16, 12, 8, 12),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Icon(Icons.info_outline_rounded, color: theme.colorScheme.onErrorContainer),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    title,
                    style: theme.textTheme.bodyLarge?.copyWith(
                      color: theme.colorScheme.onErrorContainer,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                  if (body != null)
                    Text(
                      body,
                      style: theme.textTheme.bodyMedium?.copyWith(
                        color: theme.colorScheme.onErrorContainer,
                      ),
                    ),
                  if (settings)
                    TextButton(onPressed: onSettings, child: Text(s.t('driver.openSettings'))),
                ],
              ),
            ),
            IconButton(onPressed: onDismiss, icon: const Icon(Icons.close_rounded)),
          ],
        ),
      ),
    );
  }
}
