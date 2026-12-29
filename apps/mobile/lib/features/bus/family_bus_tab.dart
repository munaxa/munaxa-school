import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../data/bus/bus_api.dart';
import '../../l10n/formats.dart';
import '../../l10n/strings.dart';
import 'bus_map.dart';
import 'bus_providers.dart';

/// Loads one family view: a parent's child (`studentId`) or, with null, the signed-in student.
typedef FamilyBusLoader = Future<FamilyBusView> Function(BusApi api);

/// The Bus tab for parents and students: the bus on a map during a trip, the family's stop,
/// and how fresh the position is. It asks for a new position every 10 seconds while it is the
/// visible tab ([active]); otherwise it stays quiet.
class FamilyBusTab extends ConsumerStatefulWidget {
  const FamilyBusTab({
    super.key,
    required this.loader,
    required this.loaderKey,
    this.active = true,
    this.bottomSafeArea = true,
  });

  /// Keep the card above the phone's bottom edge (a full-screen map). False when the map sits
  /// inside a page, as on the Parent Bus tab.
  final bool bottomSafeArea;

  final FamilyBusLoader loader;

  /// Changes when the loader's subject changes (another child), so the view reloads.
  final String loaderKey;
  final bool active;

  @override
  ConsumerState<FamilyBusTab> createState() => _FamilyBusTabState();
}

class _FamilyBusTabState extends ConsumerState<FamilyBusTab> {
  FamilyBusView? _view;
  Object? _error;
  bool _loading = true;
  Timer? _poll;
  Timer? _tick;

  @override
  void initState() {
    super.initState();
    _load();
    _schedule();
  }

  @override
  void didUpdateWidget(covariant FamilyBusTab old) {
    super.didUpdateWidget(old);
    if (old.loaderKey != widget.loaderKey) {
      setState(() {
        _view = null;
        _loading = true;
      });
      _load();
    }
    if (old.active != widget.active) {
      if (widget.active) _load();
      _schedule();
    }
  }

  void _schedule() {
    _poll?.cancel();
    _tick?.cancel();
    if (!widget.active) return;
    _poll = Timer.periodic(busRefreshInterval, (_) => _load());
    // Keeps "Updated 8 s ago" moving between refreshes.
    _tick = Timer.periodic(const Duration(seconds: 1), (_) {
      if (mounted && _view?.liveBus != null) setState(() {});
    });
  }

  Future<void> _load() async {
    final key = widget.loaderKey;
    try {
      final view = await widget.loader(ref.read(busApiProvider));
      if (!mounted || key != widget.loaderKey) return;
      setState(() {
        _view = view;
        _error = null;
        _loading = false;
      });
    } catch (e) {
      if (!mounted || key != widget.loaderKey) return;
      setState(() {
        _error = e;
        _loading = false;
      });
    }
  }

  @override
  void dispose() {
    _poll?.cancel();
    _tick?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final s = ref.watch(stringsProvider);
    final view = _view;
    if (_loading && view == null) return const Center(child: CircularProgressIndicator());
    if (view == null) {
      if (_error is BusTrackingUnavailable) {
        return _Message(icon: Icons.directions_bus_outlined, title: s.t('bus.unavailable'));
      }
      return _Message(
        icon: Icons.cloud_off_outlined,
        title: s.t('common.loadError'),
        action: FilledButton.tonal(onPressed: _load, child: Text(s.t('common.retry'))),
      );
    }
    if (!view.assigned) {
      return _Message(
        icon: Icons.directions_bus_outlined,
        title: s.t('bus.notAssigned'),
        body: s.t('bus.notAssignedHint'),
      );
    }
    return BusStatusView(view: view, now: DateTime.now(), bottomSafeArea: widget.bottomSafeArea);
  }
}

/// The map with the status card over it. Public for tests and design screenshots.
///
/// The card starts small (status, bus, distance) so the map stays clear; a tap opens the details
/// (owner, 29 Dec 2026: "the card covers the map").
class BusStatusView extends ConsumerStatefulWidget {
  const BusStatusView({
    super.key,
    required this.view,
    required this.now,
    this.expanded = false,
    this.bottomSafeArea = true,
  });

  /// See [FamilyBusTab.bottomSafeArea].
  final bool bottomSafeArea;

  final FamilyBusView view;
  final DateTime now;

  /// Start with the details open (screenshots).
  final bool expanded;

  @override
  ConsumerState<BusStatusView> createState() => _BusStatusViewState();
}

class _BusStatusViewState extends ConsumerState<BusStatusView> {
  late bool _expanded = widget.expanded;

  @override
  Widget build(BuildContext context) {
    final view = widget.view;
    final now = widget.now;
    final s = ref.watch(stringsProvider);
    final fmt = ref.watch(formatsProvider);
    final theme = Theme.of(context);
    final scheme = theme.colorScheme;
    final mapBuilder = ref.watch(busMapBuilderProvider);

    final bus = view.liveBus ?? (view.buses.isEmpty ? null : view.buses.first);
    final position = view.liveBus?.trip?.position;
    final stop = view.stop;
    final stopPoint = stop != null && stop.hasLocation ? MapPoint(stop.lat!, stop.lng!) : null;
    final busPoint = position == null ? null : MapPoint(position.lat, position.lng);
    final road = [
      for (final p in view.liveBus?.trip?.road ?? const <(double, double)>[]) MapPoint(p.$1, p.$2),
    ];

    final _State state = view.liveBus == null
        ? _State.idle
        : (position != null && position.fresh ? _State.live : _State.stale);

    String? updated;
    if (position != null) {
      final secs = now.difference(position.at).inSeconds.clamp(0, 1 << 30);
      updated = secs < 120
          ? s.f('bus.updatedSecs', {'n': fmt.number(secs)})
          : s.f('bus.updatedMins', {'n': fmt.number(secs ~/ 60)});
    }
    String? distance;
    if (busPoint != null && stopPoint != null) {
      final m = distanceMetres(busPoint, stopPoint);
      final d = m >= 1000
          ? s.f('bus.km', {'n': fmt.decimal1(m / 1000)})
          : s.f('bus.m', {'n': fmt.number((m / 50).round() * 50)});
      distance = s.f('bus.fromStop', {'d': d});
    }

    // A morning trip carries everyone; otherwise name the afternoon trip this child rides.
    final round = bus?.trip?.tripRound == morningTrip
        ? s.t('bus.morning')
        : switch (view.tripRound) {
            1 => s.t('bus.round1'),
            2 => s.t('bus.round2'),
            _ => s.t('bus.roundBoth'),
          };

    return Stack(
      children: [
        Positioned.fill(
          child: mapBuilder(
            context,
            BusMapData(
              bus: busPoint,
              busHeading: position?.heading,
              busFresh: state == _State.live,
              stop: stopPoint,
              path: road,
              bottomInset: _expanded ? 300 : 120,
              recentreLabel: s.t('bus.recentre'),
            ),
          ),
        ),
        Positioned(
          left: 12,
          right: 12,
          bottom: 12,
          child: SafeArea(
            top: false,
            bottom: widget.bottomSafeArea,
            child: Material(
              color: scheme.surface,
              borderRadius: BorderRadius.circular(20),
              elevation: 6,
              shadowColor: const Color(0x40000000),
              clipBehavior: Clip.antiAlias,
              child: InkWell(
                onTap: () => setState(() => _expanded = !_expanded),
                child: AnimatedSize(
                  duration: const Duration(milliseconds: 220),
                  curve: Curves.easeOutCubic,
                  alignment: Alignment.bottomCenter,
                  child: Padding(
                    padding: const EdgeInsets.fromLTRB(16, 12, 12, 12),
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Row(
                          children: [
                            _StatusChip(
                              state: state,
                              label: switch (state) {
                                _State.live => s.t('bus.onTheWay'),
                                _State.stale => s.t('bus.waitingSignal'),
                                _State.idle => s.t('bus.notOnTrip'),
                              },
                            ),
                            const Spacer(),
                            if (updated != null)
                              Text(
                                updated,
                                style: theme.textTheme.bodySmall?.copyWith(
                                  color: scheme.onSurfaceVariant,
                                ),
                              ),
                            Tooltip(
                              message: _expanded ? s.t('bus.hideDetails') : s.t('bus.showDetails'),
                              child: Icon(
                                _expanded
                                    ? Icons.keyboard_arrow_down_rounded
                                    : Icons.keyboard_arrow_up_rounded,
                                color: scheme.onSurfaceVariant,
                              ),
                            ),
                          ],
                        ),
                        if (!_expanded) ...[
                          const SizedBox(height: 8),
                          Text(
                            [
                              if (bus != null) bus.name,
                              if (state == _State.idle)
                                s.t('bus.notOnTripHint')
                              else if (distance != null)
                                distance,
                            ].join(' · '),
                            style: theme.textTheme.bodyMedium?.copyWith(
                              fontWeight: FontWeight.w600,
                            ),
                            maxLines: 2,
                            overflow: TextOverflow.ellipsis,
                          ),
                        ],
                        if (_expanded) ...[
                          const SizedBox(height: 14),
                          if (bus != null)
                            Row(
                              children: [
                                Container(
                                  width: 44,
                                  height: 44,
                                  decoration: BoxDecoration(
                                    color: scheme.primary.withValues(alpha: 0.12),
                                    borderRadius: BorderRadius.circular(14),
                                  ),
                                  child: Icon(Icons.directions_bus_rounded, color: scheme.primary),
                                ),
                                const SizedBox(width: 12),
                                Expanded(
                                  child: Column(
                                    crossAxisAlignment: CrossAxisAlignment.start,
                                    children: [
                                      Text(
                                        bus.name,
                                        style: theme.textTheme.titleMedium?.copyWith(
                                          fontWeight: FontWeight.w700,
                                        ),
                                      ),
                                      Text(
                                        [
                                          if (bus.label != null && bus.label!.isNotEmpty)
                                            bus.plateNumber,
                                          if (view.routeName != null) view.routeName!,
                                          round,
                                        ].join(' · '),
                                        style: theme.textTheme.bodySmall?.copyWith(
                                          color: scheme.onSurfaceVariant,
                                        ),
                                        maxLines: 1,
                                        overflow: TextOverflow.ellipsis,
                                      ),
                                    ],
                                  ),
                                ),
                              ],
                            ),
                          if (state == _State.idle) ...[
                            const SizedBox(height: 10),
                            Text(
                              s.t('bus.notOnTripHint'),
                              style: theme.textTheme.bodyMedium?.copyWith(
                                color: scheme.onSurfaceVariant,
                              ),
                            ),
                          ],
                          if (stop != null) ...[
                            const Divider(height: 28),
                            Row(
                              children: [
                                Icon(Icons.place_rounded, color: scheme.primary, size: 22),
                                const SizedBox(width: 10),
                                Expanded(
                                  child: Column(
                                    crossAxisAlignment: CrossAxisAlignment.start,
                                    children: [
                                      Text(
                                        stop.home ? s.t('bus.pickedUpAt') : s.t('bus.yourStop'),
                                        style: theme.textTheme.labelMedium?.copyWith(
                                          color: scheme.onSurfaceVariant,
                                        ),
                                      ),
                                      Text(
                                        stop.home ? s.t('bus.yourHome') : stop.name,
                                        style: theme.textTheme.bodyLarge?.copyWith(
                                          fontWeight: FontWeight.w600,
                                        ),
                                      ),
                                      Text(
                                        [
                                          if (stop.pickupTime != null)
                                            s.f('bus.pickupAt', {'t': stop.pickupTime!}),
                                          if (distance != null) distance,
                                        ].join(' · '),
                                        style: theme.textTheme.bodySmall?.copyWith(
                                          color: scheme.onSurfaceVariant,
                                        ),
                                      ),
                                    ],
                                  ),
                                ),
                              ],
                            ),
                          ],
                          const SizedBox(height: 12),
                          Row(
                            children: [
                              Icon(
                                Icons.lock_outline_rounded,
                                size: 14,
                                color: scheme.onSurfaceVariant,
                              ),
                              const SizedBox(width: 6),
                              Expanded(
                                child: Text(
                                  s.t('bus.privacy'),
                                  style: theme.textTheme.labelSmall?.copyWith(
                                    color: scheme.onSurfaceVariant,
                                  ),
                                ),
                              ),
                            ],
                          ),
                        ],
                      ],
                    ),
                  ),
                ),
              ),
            ),
          ),
        ),
      ],
    );
  }
}

enum _State { live, stale, idle }

class _StatusChip extends StatelessWidget {
  const _StatusChip({required this.state, required this.label});

  final _State state;
  final String label;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    final (Color fg, Color bg) = switch (state) {
      _State.live => (scheme.primary, scheme.primary.withValues(alpha: 0.12)),
      _State.stale => (const Color(0xFF9A6212), const Color(0x33E8A33D)),
      _State.idle => (scheme.onSurfaceVariant, scheme.onSurfaceVariant.withValues(alpha: 0.12)),
    };
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
      decoration: BoxDecoration(color: bg, borderRadius: BorderRadius.circular(999)),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Container(
            width: 8,
            height: 8,
            decoration: BoxDecoration(color: fg, shape: BoxShape.circle),
          ),
          const SizedBox(width: 8),
          Text(
            label,
            style: TextStyle(color: fg, fontWeight: FontWeight.w700, fontSize: 13),
          ),
        ],
      ),
    );
  }
}

class _Message extends StatelessWidget {
  const _Message({required this.icon, required this.title, this.body, this.action});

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
            Container(
              width: 72,
              height: 72,
              decoration: BoxDecoration(
                color: theme.colorScheme.primary.withValues(alpha: 0.1),
                shape: BoxShape.circle,
              ),
              child: Icon(icon, size: 36, color: theme.colorScheme.primary),
            ),
            const SizedBox(height: 16),
            Text(title, textAlign: TextAlign.center, style: theme.textTheme.titleMedium),
            if (body != null) ...[
              const SizedBox(height: 8),
              Text(
                body!,
                textAlign: TextAlign.center,
                style: theme.textTheme.bodyMedium?.copyWith(
                  color: theme.colorScheme.onSurfaceVariant,
                ),
              ),
            ],
            if (action != null) ...[const SizedBox(height: 16), action!],
          ],
        ),
      ),
    );
  }
}
