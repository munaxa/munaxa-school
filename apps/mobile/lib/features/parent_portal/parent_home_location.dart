import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:maplibre_gl/maplibre_gl.dart';

import '../../core/theme/tokens.dart';
import '../../data/bus/bus_api.dart';
import '../../l10n/formats.dart';
import '../../l10n/strings.dart';
import '../bus/bus_map.dart';
import '../bus/bus_providers.dart';
import '../student/student_ui.dart';
import 'parent_ui.dart';

/// The child's home as the school saved it (owner, 27 Dec 2026). The office sets it at
/// registration with the parent pointing at the map; here the parent can send it or move it, up
/// to 2 km from the school's point. A child with no shared stop is picked up at home.
final childHomeProvider = FutureProvider.autoDispose.family<HomeLocation?, String>((
  ref,
  studentId,
) {
  return ref.watch(busApiProvider).childHome(studentId);
});

/// Under the Bus tab: "Home location" with Set or Change.
class ParentHomeSection extends ConsumerWidget {
  const ParentHomeSection({super.key, required this.studentId});

  final String studentId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(stringsProvider);
    final home = ref.watch(childHomeProvider(studentId));
    // Bus tracking off for this school: nothing to show.
    if (home.hasError && home.error is BusTrackingUnavailable) return const SizedBox.shrink();
    final value = home.valueOrNull;
    final subtitle = home.isLoading
        ? s.t('common.loading')
        : value == null
        ? s.t('home.none')
        : !value.confirmed
        ? s.t('home.waiting')
        : value.byParent
        ? s.t('home.yourChange')
        : s.t('home.saved');
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        StudentSectionTitle(title: s.t('home.title')),
        StudentPanelRows(
          indent: AppSpace.lg,
          children: [
            ParentRow(
              icon: Icons.home_rounded,
              title: value == null ? s.t('home.set') : s.t('home.change'),
              subtitle: subtitle,
              onTap: home.isLoading ? null : () => _open(context, ref, s, value),
            ),
          ],
        ),
      ],
    );
  }

  Future<void> _open(BuildContext context, WidgetRef ref, AppStrings s, HomeLocation? home) async {
    final saved = await Navigator.of(context).push<HomeLocation>(
      MaterialPageRoute(
        fullscreenDialog: true,
        builder: (_) => HomePickerScreen(studentId: studentId, home: home),
      ),
    );
    ref.invalidate(childHomeProvider(studentId));
    if (saved != null && context.mounted) {
      ScaffoldMessenger.maybeOf(context)?.showSnackBar(
        SnackBar(content: Text(saved.confirmed ? s.t('home.savedNow') : s.t('home.sentNow'))),
      );
    }
  }
}

/// The map under the fixed pin. Tests and screenshots replace it (no native map view).
typedef HomePickerMapBuilder =
    Widget Function(
      BuildContext context,
      MapPoint start,
      MapPoint? anchor,
      double maxMetres,
      ValueChanged<MapPoint> onMoved,
    );

final homePickerMapBuilderProvider = Provider<HomePickerMapBuilder>(
  (ref) =>
      (context, start, anchor, maxMetres, onMoved) =>
          _LiveHomeMap(start: start, anchor: anchor, maxMetres: maxMetres, onMoved: onMoved),
);

/// Move the map until the pin is on the home, then Save. Within 2 km of the school's point.
class HomePickerScreen extends ConsumerStatefulWidget {
  const HomePickerScreen({super.key, required this.studentId, this.home});

  final String studentId;
  final HomeLocation? home;

  @override
  ConsumerState<HomePickerScreen> createState() => _HomePickerScreenState();
}

class _HomePickerScreenState extends ConsumerState<HomePickerScreen> {
  late MapPoint _at;
  bool _busy = false;
  String? _error;

  MapPoint? get _anchor {
    final h = widget.home;
    return h != null && h.hasAnchor ? MapPoint(h.anchorLat!, h.anchorLng!) : null;
  }

  double get _max => widget.home?.maxMoveMetres ?? 2000;

  @override
  void initState() {
    super.initState();
    final h = widget.home;
    // Amman until a home is known.
    _at = h == null ? const MapPoint(31.9539, 35.9106) : MapPoint(h.lat, h.lng);
  }

  bool get _tooFar {
    final a = _anchor;
    return a != null && distanceMetres(a, _at) > _max;
  }

  Future<void> _save(AppStrings s) async {
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final saved = await ref
          .read(busApiProvider)
          .saveChildHome(widget.studentId, _at.lat, _at.lng);
      if (mounted) Navigator.of(context).pop(saved);
    } on HomeTooFarException {
      if (mounted) setState(() => _error = s.t('home.tooFar'));
    } catch (_) {
      if (mounted) setState(() => _error = s.t('common.loadError'));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final s = ref.watch(stringsProvider);
    final fmt = ref.watch(formatsProvider);
    final theme = Theme.of(context);
    final scheme = theme.colorScheme;
    final mapBuilder = ref.watch(homePickerMapBuilderProvider);
    final anchor = _anchor;
    final tooFar = _tooFar;
    // "2 km", not "2.0 km".
    final km = _max % 1000 == 0 ? fmt.number((_max / 1000).round()) : fmt.decimal1(_max / 1000);
    return Scaffold(
      appBar: AppBar(title: Text(s.t('home.title'))),
      body: Stack(
        children: [
          Positioned.fill(
            child: mapBuilder(context, _at, anchor, _max, (p) => setState(() => _at = p)),
          ),
          // The pin stays in the middle; the map moves under it.
          IgnorePointer(
            child: Center(
              child: Padding(
                padding: const EdgeInsets.only(bottom: 44),
                child: Icon(
                  Icons.location_on_rounded,
                  size: 48,
                  color: tooFar ? scheme.error : scheme.primary,
                ),
              ),
            ),
          ),
          Positioned(
            left: 12,
            right: 12,
            bottom: 12,
            child: SafeArea(
              top: false,
              child: Material(
                color: scheme.surface,
                elevation: 6,
                borderRadius: BorderRadius.circular(24),
                child: Padding(
                  padding: const EdgeInsets.fromLTRB(20, 16, 20, 16),
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      Text(
                        s.t('home.pickHint'),
                        style: theme.textTheme.bodyLarge?.copyWith(fontWeight: FontWeight.w600),
                      ),
                      const SizedBox(height: 6),
                      Text(
                        anchor == null ? s.t('home.firstNote') : s.f('home.limitNote', {'km': km}),
                        style: theme.textTheme.bodySmall?.copyWith(color: scheme.onSurfaceVariant),
                      ),
                      if (tooFar || _error != null) ...[
                        const SizedBox(height: 8),
                        Text(
                          _error ?? s.f('home.tooFarHere', {'km': km}),
                          style: theme.textTheme.bodyMedium?.copyWith(color: scheme.error),
                        ),
                      ],
                      const SizedBox(height: 12),
                      FilledButton(
                        onPressed: _busy || tooFar ? null : () => _save(s),
                        child: Text(_busy ? s.t('home.saving') : s.t('home.save')),
                      ),
                    ],
                  ),
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }
}

/// The real map: MapLibre on Munaxa's own map, with the 2 km area around the school's point.
class _LiveHomeMap extends StatefulWidget {
  const _LiveHomeMap({
    required this.start,
    required this.anchor,
    required this.maxMetres,
    required this.onMoved,
  });

  final MapPoint start;
  final MapPoint? anchor;
  final double maxMetres;
  final ValueChanged<MapPoint> onMoved;

  @override
  State<_LiveHomeMap> createState() => _LiveHomeMapState();
}

class _LiveHomeMapState extends State<_LiveHomeMap> {
  MapLibreMapController? _controller;

  /// A circle of [metres] around [c] as a polygon (MapLibre circles are sized in pixels).
  List<LatLng> _ring(MapPoint c, double metres) {
    const steps = 64;
    final dLat = metres / 111_195;
    final dLng = metres / (111_195 * math.cos(c.lat * math.pi / 180));
    return [
      for (var i = 0; i <= steps; i++)
        LatLng(
          c.lat + dLat * math.sin(2 * math.pi * i / steps),
          c.lng + dLng * math.cos(2 * math.pi * i / steps),
        ),
    ];
  }

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    String hex(Color color) =>
        '#${(color.toARGB32() & 0xFFFFFF).toRadixString(16).padLeft(6, '0')}';
    return MapLibreMap(
      styleString: mapStyleUrl(
        dark: Theme.of(context).brightness == Brightness.dark,
        languageCode: Localizations.localeOf(context).languageCode,
      ),
      initialCameraPosition: CameraPosition(
        target: LatLng(widget.start.lat, widget.start.lng),
        zoom: 16,
      ),
      trackCameraPosition: true,
      rotateGesturesEnabled: false,
      tiltGesturesEnabled: false,
      compassEnabled: false,
      myLocationEnabled: false,
      attributionButtonPosition: AttributionButtonPosition.bottomLeft,
      onMapCreated: (c) => _controller = c,
      onStyleLoadedCallback: () async {
        final c = _controller;
        final a = widget.anchor;
        if (c == null || a == null) return;
        await c.addFill(
          FillOptions(
            geometry: [_ring(a, widget.maxMetres)],
            fillColor: hex(scheme.primary),
            fillOpacity: 0.08,
            fillOutlineColor: hex(scheme.primary),
          ),
        );
      },
      onCameraIdle: () {
        final target = _controller?.cameraPosition?.target;
        if (target != null) widget.onMoved(MapPoint(target.latitude, target.longitude));
      },
    );
  }
}
