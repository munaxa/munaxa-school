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
import '../bus/place_search.dart';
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
        : value.hasPending
        ? s.t('home.changeWaiting')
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
        SnackBar(
          content: Text(
            !saved.confirmed || saved.hasPending ? s.t('home.sentNow') : s.t('home.changeBack'),
          ),
        ),
      );
    }
  }
}

/// A request to move the map (a place picked in the search). A new [key] moves it again.
class MapJump {
  const MapJump(this.point, this.zoom, this.key);
  final MapPoint point;
  final double zoom;
  final int key;
}

/// The map under the fixed pin. Tests and screenshots replace it (no native map view).
typedef HomePickerMapBuilder =
    Widget Function(
      BuildContext context,
      MapPoint start,
      MapPoint? anchor,
      double maxMetres,
      ValueChanged<MapPoint> onMoved,
      MapJump? jump,
    );

final homePickerMapBuilderProvider = Provider<HomePickerMapBuilder>(
  (ref) =>
      (context, start, anchor, maxMetres, onMoved, jump) => _LiveHomeMap(
        start: start,
        anchor: anchor,
        maxMetres: maxMetres,
        onMoved: onMoved,
        jump: jump,
      ),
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
  MapJump? _jump;
  final _search = TextEditingController();
  final _searchFocus = FocusNode();
  List<PlaceHit> _hits = const [];

  @override
  void dispose() {
    _search.dispose();
    _searchFocus.dispose();
    super.dispose();
  }

  void _pick(PlaceHit hit) {
    _search.text = hit.name;
    _searchFocus.unfocus();
    setState(() {
      _hits = const [];
      _at = MapPoint(hit.lat, hit.lng);
      _jump = MapJump(_at, hit.zoom, DateTime.now().microsecondsSinceEpoch);
    });
  }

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
    _at = h == null
        ? const MapPoint(31.9539, 35.9106)
        : h.hasPending
        ? MapPoint(h.pendingLat!, h.pendingLng!)
        : MapPoint(h.lat, h.lng);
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
    // Without the place list the map still works by hand: no search box.
    final places = ref.watch(placeIndexProvider).valueOrNull;
    final anchor = _anchor;
    final tooFar = _tooFar;
    // "2 km", not "2.0 km".
    final km = _max % 1000 == 0 ? fmt.number((_max / 1000).round()) : fmt.decimal1(_max / 1000);
    return Scaffold(
      appBar: AppBar(title: Text(s.t('home.title'))),
      body: Stack(
        children: [
          Positioned.fill(
            child: mapBuilder(context, _at, anchor, _max, (p) => setState(() => _at = p), _jump),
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
          if (places != null)
            Positioned(
              left: 12,
              right: 12,
              top: 12,
              child: _PlaceSearchBox(
                controller: _search,
                focus: _searchFocus,
                hint: s.t('home.search'),
                hits: _hits,
                noneText: _search.text.trim().length >= 2 && _hits.isEmpty && _searchFocus.hasFocus
                    ? s.t('home.searchNone')
                    : null,
                kindLabel: (k) => s.t(switch (k) {
                  PlaceKind.town => 'home.kindTown',
                  PlaceKind.area => 'home.kindArea',
                  PlaceKind.street => 'home.kindStreet',
                  PlaceKind.landmark => 'home.kindLandmark',
                }),
                onChanged: (q) => setState(() => _hits = places.search(q, s.lang)),
                onPick: _pick,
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
    this.jump,
  });

  final MapPoint start;
  final MapPoint? anchor;
  final double maxMetres;
  final ValueChanged<MapPoint> onMoved;
  final MapJump? jump;

  @override
  State<_LiveHomeMap> createState() => _LiveHomeMapState();
}

class _LiveHomeMapState extends State<_LiveHomeMap> {
  MapLibreMapController? _controller;

  @override
  void didUpdateWidget(covariant _LiveHomeMap old) {
    super.didUpdateWidget(old);
    final j = widget.jump;
    if (j != null && j.key != old.jump?.key) {
      _controller?.animateCamera(
        CameraUpdate.newLatLngZoom(LatLng(j.point.lat, j.point.lng), j.zoom),
      );
    }
  }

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

/// The search box over the map, with its results under it.
class _PlaceSearchBox extends StatelessWidget {
  const _PlaceSearchBox({
    required this.controller,
    required this.focus,
    required this.hint,
    required this.hits,
    required this.noneText,
    required this.kindLabel,
    required this.onChanged,
    required this.onPick,
  });

  final TextEditingController controller;
  final FocusNode focus;
  final String hint;
  final List<PlaceHit> hits;
  final String? noneText;
  final String Function(PlaceKind) kindLabel;
  final ValueChanged<String> onChanged;
  final ValueChanged<PlaceHit> onPick;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final scheme = theme.colorScheme;
    final none = noneText;
    return Material(
      color: scheme.surface,
      elevation: 6,
      borderRadius: BorderRadius.circular(20),
      clipBehavior: Clip.antiAlias,
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          TextField(
            controller: controller,
            focusNode: focus,
            onChanged: onChanged,
            textInputAction: TextInputAction.search,
            onSubmitted: (_) {
              if (hits.isNotEmpty) onPick(hits.first);
            },
            decoration: InputDecoration(
              hintText: hint,
              prefixIcon: const Icon(Icons.search_rounded),
              suffixIcon: controller.text.isEmpty
                  ? null
                  : IconButton(
                      icon: const Icon(Icons.close_rounded),
                      tooltip: MaterialLocalizations.of(context).deleteButtonTooltip,
                      onPressed: () {
                        controller.clear();
                        onChanged('');
                      },
                    ),
              border: InputBorder.none,
              enabledBorder: InputBorder.none,
              focusedBorder: InputBorder.none,
              filled: false,
              contentPadding: const EdgeInsets.symmetric(vertical: 14),
            ),
          ),
          if (hits.isNotEmpty) ...[
            const Divider(height: 1),
            ConstrainedBox(
              constraints: const BoxConstraints(maxHeight: 280),
              child: ListView(
                shrinkWrap: true,
                padding: EdgeInsets.zero,
                children: [
                  for (final hit in hits)
                    ListTile(
                      dense: true,
                      leading: Icon(switch (hit.kind) {
                        PlaceKind.town => Icons.location_city_rounded,
                        PlaceKind.area => Icons.holiday_village_rounded,
                        PlaceKind.street => Icons.signpost_rounded,
                        PlaceKind.landmark => Icons.place_rounded,
                      }, color: scheme.primary),
                      title: Text(hit.name, maxLines: 1, overflow: TextOverflow.ellipsis),
                      subtitle: Text(
                        [kindLabel(hit.kind), if (hit.area.isNotEmpty) hit.area].join(' · '),
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                      ),
                      onTap: () => onPick(hit),
                    ),
                ],
              ),
            ),
          ] else if (none != null) ...[
            const Divider(height: 1),
            Padding(
              padding: const EdgeInsets.all(14),
              child: Text(
                none,
                style: theme.textTheme.bodyMedium?.copyWith(color: scheme.onSurfaceVariant),
              ),
            ),
          ],
        ],
      ),
    );
  }
}
