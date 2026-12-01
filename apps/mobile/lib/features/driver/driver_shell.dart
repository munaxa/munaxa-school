import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../data/bus/bus_api.dart';
import '../../l10n/formats.dart';
import '../../l10n/strings.dart';
import '../auth/auth_controller.dart';
import '../bus/bus_map.dart';
import '../settings/locale_toggle.dart';
import 'driver_trip_controller.dart';
import 'location_source.dart';

/// The Munaxa Driver app: one screen. Pick the trip, Start, drive, End.
class DriverShell extends ConsumerWidget {
  const DriverShell({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(stringsProvider);
    final home = ref.watch(driverHomeProvider);
    final trip = ref.watch(driverTripProvider);
    return Scaffold(
      appBar: AppBar(
        title: const Text('Munaxa Driver'),
        actions: [
          const LocaleToggleButton(),
          if (!trip.onTrip)
            IconButton(
              icon: const Icon(Icons.logout),
              tooltip: s.t('common.signOut'),
              onPressed: () => ref.read(authControllerProvider.notifier).logout(),
            ),
        ],
      ),
      body: home.when(
        loading: () => const Center(child: CircularProgressIndicator()),
        error: (e, _) => _Centered(
          icon: e is BusTrackingUnavailable
              ? Icons.directions_bus_outlined
              : Icons.cloud_off_outlined,
          title: e is BusTrackingUnavailable ? s.t('bus.unavailable') : s.t('common.loadError'),
          action: FilledButton.tonal(
            onPressed: () => ref.invalidate(driverHomeProvider),
            child: Text(s.t('common.retry')),
          ),
        ),
        data: (data) => DriverHomeView(home: data, trip: trip),
      ),
    );
  }
}

/// The driver's screen for a loaded home. Public for tests and design screenshots.
class DriverHomeView extends ConsumerStatefulWidget {
  const DriverHomeView({super.key, required this.home, required this.trip, this.now});

  final DriverHome home;
  final DriverTripState trip;

  /// Fixed clock for screenshots; null uses the real time.
  final DateTime? now;

  @override
  ConsumerState<DriverHomeView> createState() => _DriverHomeViewState();
}

class _DriverHomeViewState extends ConsumerState<DriverHomeView> {
  String? _busId;
  int? _round;
  Timer? _tick;

  @override
  void initState() {
    super.initState();
    if (widget.now == null) {
      _tick = Timer.periodic(const Duration(seconds: 1), (_) {
        if (mounted && widget.trip.onTrip) setState(() {});
      });
    }
  }

  @override
  void dispose() {
    _tick?.cancel();
    super.dispose();
  }

  DriverBus? get _bus {
    final buses = widget.home.buses;
    final id = widget.trip.busId ?? _busId;
    for (final b in buses) {
      if (b.id == id) return b;
    }
    return buses.length == 1 ? buses.first : null;
  }

  @override
  Widget build(BuildContext context) {
    final s = ref.watch(stringsProvider);
    final lang = ref.watch(stringsProvider).lang;
    final theme = Theme.of(context);
    final home = widget.home;
    final trip = widget.trip;

    if (home.buses.isEmpty) {
      return _Centered(
        icon: Icons.directions_bus_outlined,
        title: s.t('driver.noBus'),
        body: s.t('driver.noBusHint'),
      );
    }
    final bus = _bus;
    if (bus == null) {
      return _BusChooser(buses: home.buses, onPick: (id) => setState(() => _busId = id));
    }

    final round = bus.tripRound ?? _round ?? _defaultRound(bus);
    final controller = ref.read(driverTripProvider.notifier);
    final openTrip = !trip.onTrip && bus.trip != null;

    return SafeArea(
      child: Column(
        children: [
          Expanded(
            child: ListView(
              padding: const EdgeInsets.fromLTRB(20, 8, 20, 20),
              children: [
                if (trip.notice != DriverNotice.none)
                  _NoticeCard(
                    notice: trip.notice,
                    onDismiss: controller.dismissNotice,
                    onSettings: () => ref.read(locationSourceProvider).openSettings(),
                  ),
                if (trip.onTrip)
                  _SharingPanel(trip: trip, now: widget.now ?? DateTime.now())
                else ...[
                  Text(
                    s.f('driver.hello', {'name': home.firstName(lang)}),
                    style: theme.textTheme.headlineSmall?.copyWith(fontWeight: FontWeight.w700),
                  ),
                  const SizedBox(height: 16),
                ],
                _BusCard(bus: bus, stopsLabel: s.f('driver.stops', {'n': '${bus.stops.length}'})),
                if (!trip.onTrip && bus.tripRound == null) ...[
                  const SizedBox(height: 20),
                  Text(s.t('driver.whichTrip'), style: theme.textTheme.titleSmall),
                  const SizedBox(height: 8),
                  SegmentedButton<int>(
                    style: SegmentedButton.styleFrom(
                      minimumSize: const Size.fromHeight(52),
                      textStyle: theme.textTheme.titleSmall,
                    ),
                    showSelectedIcon: false,
                    segments: [
                      ButtonSegment(value: 1, label: Text(_roundLabel(s, 1, bus.round1Time))),
                      ButtonSegment(value: 2, label: Text(_roundLabel(s, 2, bus.round2Time))),
                    ],
                    selected: {round},
                    onSelectionChanged: (v) => setState(() => _round = v.first),
                  ),
                ],
                if (openTrip) ...[
                  const SizedBox(height: 16),
                  Text(s.t('driver.openTrip'), style: theme.textTheme.bodyLarge),
                ],
                if (bus.busyWithOtherDriver) ...[
                  const SizedBox(height: 16),
                  Text(
                    s.t('driver.busy'),
                    style: theme.textTheme.bodyLarge?.copyWith(color: theme.colorScheme.error),
                  ),
                ],
                if (bus.stops.isNotEmpty) ...[
                  const SizedBox(height: 20),
                  _StopsList(stops: bus.stops),
                ],
                const SizedBox(height: 16),
                Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Icon(
                      Icons.lock_outline_rounded,
                      size: 16,
                      color: theme.colorScheme.onSurfaceVariant,
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: Text(
                        s.t('driver.privacy'),
                        style: theme.textTheme.bodySmall?.copyWith(
                          color: theme.colorScheme.onSurfaceVariant,
                        ),
                      ),
                    ),
                  ],
                ),
              ],
            ),
          ),
          Padding(
            padding: const EdgeInsets.fromLTRB(20, 8, 20, 20),
            child: trip.onTrip
                ? _BigButton(
                    label: trip.busy ? s.t('driver.ending') : s.t('driver.end'),
                    icon: Icons.stop_rounded,
                    colour: theme.colorScheme.error,
                    onPressed: trip.busy ? null : () => _confirmEnd(context, s),
                  )
                : _BigButton(
                    label: trip.busy
                        ? s.t('driver.starting')
                        : openTrip
                        ? s.t('driver.continue')
                        : s.t('driver.start'),
                    icon: Icons.play_arrow_rounded,
                    colour: theme.colorScheme.primary,
                    onPressed: trip.busy || bus.busyWithOtherDriver
                        ? null
                        : () => controller.start(
                            bus.id,
                            tripRound: bus.tripRound == null ? round : null,
                          ),
                  ),
          ),
        ],
      ),
    );
  }

  int _defaultRound(DriverBus bus) {
    // Afternoon trips are usually the 2nd: after noon, offer the 2nd first.
    return (widget.now ?? DateTime.now()).hour >= 12 ? 2 : 1;
  }

  String _roundLabel(AppStrings s, int round, String? time) {
    final name = s.t(round == 1 ? 'bus.round1' : 'bus.round2');
    return time == null || time.isEmpty ? name : '$name · $time';
  }

  Future<void> _confirmEnd(BuildContext context, AppStrings s) async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: Text(s.t('driver.endConfirmTitle')),
        content: Text(s.t('driver.endConfirmBody')),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(context, false),
            child: Text(s.t('driver.cancel')),
          ),
          FilledButton(
            style: FilledButton.styleFrom(backgroundColor: Theme.of(context).colorScheme.error),
            onPressed: () => Navigator.pop(context, true),
            child: Text(s.t('driver.end')),
          ),
        ],
      ),
    );
    if (ok == true) {
      await ref.read(driverTripProvider.notifier).end();
      ref.invalidate(driverHomeProvider);
    }
  }
}

class _SharingPanel extends ConsumerWidget {
  const _SharingPanel({required this.trip, required this.now});

  final DriverTripState trip;
  final DateTime now;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(stringsProvider);
    final fmt = ref.watch(formatsProvider);
    final scheme = Theme.of(context).colorScheme;
    final theme = Theme.of(context);
    final offline =
        trip.pending > 1 &&
        (trip.lastSentAt == null || now.difference(trip.lastSentAt!) > const Duration(seconds: 30));
    final elapsed = now.difference(trip.startedAt ?? now);
    final h = elapsed.inHours, m = elapsed.inMinutes % 60;
    final elapsedText = h > 0
        ? s.f('driver.hoursMinutes', {'h': fmt.number(h), 'm': fmt.number(m)})
        : s.f('driver.minutes', {'n': fmt.number(m)});
    final status = trip.lastFixAt == null
        ? s.t('driver.waitingGps')
        : offline
        ? s.f('driver.offline', {'n': fmt.number(trip.pending)})
        : s.f('driver.lastSent', {
            'n': fmt.number(now.difference(trip.lastSentAt ?? now).inSeconds.clamp(0, 999)),
          });
    final bg = offline ? const Color(0xFFB7791F) : scheme.primary;
    return Container(
      margin: const EdgeInsets.only(bottom: 16),
      padding: const EdgeInsets.all(20),
      decoration: BoxDecoration(color: bg, borderRadius: BorderRadius.circular(24)),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              const _Pulse(),
              const SizedBox(width: 12),
              Expanded(
                child: Text(
                  s.t('driver.sharing'),
                  style: theme.textTheme.titleLarge?.copyWith(
                    color: Colors.white,
                    fontWeight: FontWeight.w800,
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(height: 12),
          Text(
            s.f('driver.onTripFor', {'t': elapsedText}),
            style: theme.textTheme.bodyLarge?.copyWith(color: Colors.white),
          ),
          const SizedBox(height: 4),
          Text(status, style: theme.textTheme.bodyMedium?.copyWith(color: Colors.white70)),
        ],
      ),
    );
  }
}

class _Pulse extends StatefulWidget {
  const _Pulse();

  @override
  State<_Pulse> createState() => _PulseState();
}

class _PulseState extends State<_Pulse> with SingleTickerProviderStateMixin {
  late final AnimationController _c = AnimationController(
    vsync: this,
    duration: const Duration(milliseconds: 1400),
  )..repeat();

  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return SizedBox(
      width: 24,
      height: 24,
      child: AnimatedBuilder(
        animation: _c,
        builder: (_, __) => Stack(
          alignment: Alignment.center,
          children: [
            Container(
              width: 12 + 12 * _c.value,
              height: 12 + 12 * _c.value,
              decoration: BoxDecoration(
                color: Colors.white.withValues(alpha: 0.4 * (1 - _c.value)),
                shape: BoxShape.circle,
              ),
            ),
            Container(
              width: 12,
              height: 12,
              decoration: const BoxDecoration(color: Colors.white, shape: BoxShape.circle),
            ),
          ],
        ),
      ),
    );
  }
}

class _BusCard extends StatelessWidget {
  const _BusCard({required this.bus, required this.stopsLabel});

  final DriverBus bus;
  final String stopsLabel;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final scheme = theme.colorScheme;
    return Card(
      margin: EdgeInsets.zero,
      elevation: 0,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(20),
        side: BorderSide(color: scheme.outlineVariant.withValues(alpha: 0.6)),
      ),
      child: Padding(
        padding: const EdgeInsets.all(18),
        child: Row(
          children: [
            Container(
              width: 56,
              height: 56,
              decoration: BoxDecoration(
                color: scheme.primary.withValues(alpha: 0.12),
                borderRadius: BorderRadius.circular(16),
              ),
              child: Icon(Icons.directions_bus_rounded, size: 32, color: scheme.primary),
            ),
            const SizedBox(width: 16),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    bus.name,
                    style: theme.textTheme.titleLarge?.copyWith(fontWeight: FontWeight.w800),
                  ),
                  const SizedBox(height: 2),
                  Text(
                    [
                      if (bus.label != null && bus.label!.isNotEmpty) bus.plateNumber,
                      if (bus.routeName != null) bus.routeName!,
                      if (bus.stops.isNotEmpty) stopsLabel,
                    ].join(' · '),
                    style: theme.textTheme.bodyMedium?.copyWith(color: scheme.onSurfaceVariant),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _StopsList extends ConsumerWidget {
  const _StopsList({required this.stops});

  final List<BusStopInfo> stops;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final theme = Theme.of(context);
    final scheme = theme.colorScheme;
    final mapBuilder = ref.watch(busMapBuilderProvider);
    final located = [
      for (final st in stops)
        if (st.hasLocation) MapPoint(st.lat!, st.lng!),
    ];
    return Card(
      margin: EdgeInsets.zero,
      elevation: 0,
      clipBehavior: Clip.antiAlias,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(20),
        side: BorderSide(color: scheme.outlineVariant.withValues(alpha: 0.6)),
      ),
      child: Column(
        children: [
          if (located.isNotEmpty)
            SizedBox(height: 160, child: mapBuilder(context, BusMapData(stops: located))),
          for (var i = 0; i < stops.length; i++)
            ListTile(
              dense: true,
              leading: CircleAvatar(
                radius: 14,
                backgroundColor: scheme.primary.withValues(alpha: 0.12),
                child: Text(
                  '${i + 1}',
                  style: TextStyle(
                    color: scheme.primary,
                    fontWeight: FontWeight.w700,
                    fontSize: 12,
                  ),
                ),
              ),
              title: Text(stops[i].name, style: theme.textTheme.bodyLarge),
              trailing: stops[i].pickupTime == null
                  ? null
                  : Text(
                      stops[i].pickupTime!,
                      style: theme.textTheme.bodyMedium?.copyWith(fontWeight: FontWeight.w600),
                    ),
            ),
        ],
      ),
    );
  }
}

class _BigButton extends StatelessWidget {
  const _BigButton({required this.label, required this.icon, required this.colour, this.onPressed});

  final String label;
  final IconData icon;
  final Color colour;
  final VoidCallback? onPressed;

  @override
  Widget build(BuildContext context) {
    return SizedBox(
      width: double.infinity,
      height: 68,
      child: FilledButton.icon(
        style: FilledButton.styleFrom(
          backgroundColor: colour,
          foregroundColor: Colors.white,
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(20)),
          textStyle: Theme.of(context).textTheme.titleLarge?.copyWith(fontWeight: FontWeight.w800),
        ),
        onPressed: onPressed,
        icon: Icon(icon, size: 30),
        label: Text(label),
      ),
    );
  }
}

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
      DriverNotice.none => ('', null, false),
    };
    return Card(
      color: theme.colorScheme.errorContainer,
      elevation: 0,
      margin: const EdgeInsets.only(bottom: 16),
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(18)),
      child: Padding(
        padding: const EdgeInsets.fromLTRB(16, 12, 8, 12),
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

class _BusChooser extends ConsumerWidget {
  const _BusChooser({required this.buses, required this.onPick});

  final List<DriverBus> buses;
  final ValueChanged<String> onPick;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(stringsProvider);
    return ListView(
      padding: const EdgeInsets.all(20),
      children: [
        Text(s.t('driver.chooseBus'), style: Theme.of(context).textTheme.titleLarge),
        const SizedBox(height: 12),
        for (final b in buses)
          Padding(
            padding: const EdgeInsets.only(bottom: 12),
            child: InkWell(
              borderRadius: BorderRadius.circular(20),
              onTap: () => onPick(b.id),
              child: _BusCard(bus: b, stopsLabel: s.f('driver.stops', {'n': '${b.stops.length}'})),
            ),
          ),
      ],
    );
  }
}

class _Centered extends StatelessWidget {
  const _Centered({required this.icon, required this.title, this.body, this.action});

  final IconData icon;
  final String title;
  final String? body;
  final Widget? action;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Center(
      child: Padding(
        padding: const EdgeInsets.all(32),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(icon, size: 56, color: theme.colorScheme.primary),
            const SizedBox(height: 16),
            Text(title, textAlign: TextAlign.center, style: theme.textTheme.titleMedium),
            if (body != null) ...[
              const SizedBox(height: 8),
              Text(body!, textAlign: TextAlign.center, style: theme.textTheme.bodyMedium),
            ],
            if (action != null) ...[const SizedBox(height: 16), action!],
          ],
        ),
      ),
    );
  }
}
