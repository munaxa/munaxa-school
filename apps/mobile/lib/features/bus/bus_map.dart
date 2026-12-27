import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:maplibre_gl/maplibre_gl.dart';

/// Munaxa's own map (munaxa-platform infra/maps): one OpenStreetMap file in the PMTiles format with
/// its styles, fonts and icons, on maps.munaxa.com. No outside map service is called. Change the
/// host with --dart-define=MAP_BASE_URL=https://….
const mapBaseUrl = String.fromEnvironment(
  'MAP_BASE_URL',
  defaultValue: 'https://maps.munaxa.com',
);

/// The style for the app's theme and language (Arabic labels in Arabic, English otherwise).
String mapStyleUrl({required bool dark, required String languageCode}) {
  final base = mapBaseUrl.endsWith('/')
      ? mapBaseUrl.substring(0, mapBaseUrl.length - 1)
      : mapBaseUrl;
  final lang = languageCode == 'ar' ? 'ar' : 'en';
  return '$base/styles/${dark ? 'dark' : 'light'}-$lang.json';
}

/// A point on the map.
class MapPoint {
  const MapPoint(this.lat, this.lng);
  final double lat;
  final double lng;
}

/// What a bus map shows: the bus (if on a trip), the family's stop, and other stops.
class BusMapData {
  const BusMapData({
    this.bus,
    this.busHeading,
    this.stop,
    this.stops = const [],
    this.busFresh = true,
    this.bottomInset = 0,
    this.path = const [],
  });

  final MapPoint? bus;

  /// The road path ahead (Driver app directions), drawn as a line.
  final List<MapPoint> path;

  /// Height (logical pixels) covered by a card at the bottom: points are kept above it.
  final double bottomInset;
  final double? busHeading;
  final bool busFresh;
  final MapPoint? stop;
  final List<MapPoint> stops;
}

typedef BusMapBuilder = Widget Function(BuildContext context, BusMapData data);

/// The map widget. Tests and screenshots replace it with [SampleBusMap] (no network, no
/// native map view).
final busMapBuilderProvider = Provider<BusMapBuilder>(
  (ref) =>
      (context, data) => LiveBusMap(data: data),
);

/// Straight-line distance in metres.
double distanceMetres(MapPoint a, MapPoint b) {
  const r = 6371000.0;
  double rad(double d) => d * math.pi / 180;
  final dLat = rad(b.lat - a.lat);
  final dLng = rad(b.lng - a.lng);
  final h =
      math.pow(math.sin(dLat / 2), 2) +
      math.cos(rad(a.lat)) * math.cos(rad(b.lat)) * math.pow(math.sin(dLng / 2), 2);
  return 2 * r * math.asin(math.min(1, math.sqrt(h)));
}

/// The real map: MapLibre with the bus and stop drawn as circles over open map data.
class LiveBusMap extends StatefulWidget {
  const LiveBusMap({super.key, required this.data});

  final BusMapData data;

  @override
  State<LiveBusMap> createState() => _LiveBusMapState();
}

class _LiveBusMapState extends State<LiveBusMap> {
  MapLibreMapController? _controller;
  bool _styleReady = false;
  Circle? _bus;
  Circle? _busHalo;
  Circle? _stop;
  final List<Circle> _stops = [];
  Line? _path;
  String _drawnPath = '';

  @override
  void didUpdateWidget(covariant LiveBusMap old) {
    super.didUpdateWidget(old);
    if (_styleReady) _sync(fit: _moved(old.data.bus, widget.data.bus));
  }

  bool _moved(MapPoint? a, MapPoint? b) => (a == null) != (b == null);

  MapPoint? get _centre =>
      widget.data.bus ??
      widget.data.stop ??
      (widget.data.stops.isEmpty ? null : widget.data.stops.first);

  Future<void> _sync({bool fit = true}) async {
    final c = _controller;
    if (c == null) return;
    final scheme = Theme.of(context).colorScheme;
    String hex(Color color) =>
        '#${(color.toARGB32() & 0xFFFFFF).toRadixString(16).padLeft(6, '0')}';
    final d = widget.data;

    // The road path ahead, under the dots.
    final pathKey = d.path.isEmpty
        ? ''
        : '${d.path.length}:${d.path.first.lat},${d.path.first.lng}:${d.path.last.lat},${d.path.last.lng}';
    if (pathKey != _drawnPath) {
      _drawnPath = pathKey;
      if (_path != null) await c.removeLine(_path!);
      _path = null;
      if (d.path.length > 1) {
        _path = await c.addLine(
          LineOptions(
            geometry: [for (final p in d.path) LatLng(p.lat, p.lng)],
            lineColor: hex(scheme.primary),
            lineWidth: 5,
            lineOpacity: 0.75,
            lineJoin: 'round',
          ),
        );
      }
    }
        // Other stops (driver view): small dots.
    if (_stops.isEmpty && d.stops.isNotEmpty) {
      for (final s in d.stops) {
        _stops.add(
          await c.addCircle(
            CircleOptions(
              geometry: LatLng(s.lat, s.lng),
              circleRadius: 5,
              circleColor: '#FFFFFF',
              circleStrokeColor: hex(scheme.primary),
              circleStrokeWidth: 2,
            ),
          ),
        );
      }
    }
    // The family's stop.
    if (d.stop != null && _stop == null) {
      _stop = await c.addCircle(
        CircleOptions(
          geometry: LatLng(d.stop!.lat, d.stop!.lng),
          circleRadius: 8,
          circleColor: '#FFFFFF',
          circleStrokeColor: hex(scheme.primary),
          circleStrokeWidth: 4,
        ),
      );
    }
    // The bus.
    final bus = d.bus;
    if (bus == null) {
      if (_bus != null) await c.removeCircle(_bus!);
      if (_busHalo != null) await c.removeCircle(_busHalo!);
      _bus = null;
      _busHalo = null;
    } else {
      final at = LatLng(bus.lat, bus.lng);
      final colour = d.busFresh ? hex(scheme.primary) : '#B7791F';
      if (_bus == null) {
        _busHalo = await c.addCircle(
          CircleOptions(geometry: at, circleRadius: 22, circleColor: colour, circleOpacity: 0.18),
        );
        _bus = await c.addCircle(
          CircleOptions(
            geometry: at,
            circleRadius: 11,
            circleColor: colour,
            circleStrokeColor: '#FFFFFF',
            circleStrokeWidth: 3,
          ),
        );
      } else {
        await c.updateCircle(_busHalo!, CircleOptions(geometry: at, circleColor: colour));
        await c.updateCircle(_bus!, CircleOptions(geometry: at, circleColor: colour));
      }
    }
    if (fit) await _fit();
  }

  Future<void> _fit() async {
    final c = _controller;
    if (c == null) return;
    final d = widget.data;
    final points = [if (d.bus != null) d.bus!, if (d.stop != null) d.stop!, ...d.stops];
    if (points.isEmpty) return;
    if (points.length == 1) {
      await c.animateCamera(CameraUpdate.newLatLngZoom(LatLng(points[0].lat, points[0].lng), 15));
      return;
    }
    var south = points.first.lat, north = south, west = points.first.lng, east = west;
    for (final p in points) {
      south = math.min(south, p.lat);
      north = math.max(north, p.lat);
      west = math.min(west, p.lng);
      east = math.max(east, p.lng);
    }
    await c.animateCamera(
      CameraUpdate.newLatLngBounds(
        LatLngBounds(southwest: LatLng(south, west), northeast: LatLng(north, east)),
        left: 60,
        top: 60,
        right: 60,
        bottom: 60 + d.bottomInset,
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final dark = Theme.of(context).brightness == Brightness.dark;
    final centre = _centre ?? const MapPoint(31.9539, 35.9106); // Amman until a point is known
    return MapLibreMap(
      styleString: mapStyleUrl(
        dark: dark,
        languageCode: Localizations.localeOf(context).languageCode,
      ),
      initialCameraPosition: CameraPosition(target: LatLng(centre.lat, centre.lng), zoom: 13),
      myLocationEnabled: false,
      rotateGesturesEnabled: false,
      tiltGesturesEnabled: false,
      compassEnabled: false,
      attributionButtonPosition: AttributionButtonPosition.bottomLeft,
      onMapCreated: (c) => _controller = c,
      onStyleLoadedCallback: () {
        _styleReady = true;
        _sync();
      },
    );
  }
}

/// A drawn stand-in for the map, used by tests and design screenshots (no network). Streets,
/// a park and the bus's way to the stop are illustrations, not real map data.
class SampleBusMap extends StatelessWidget {
  const SampleBusMap({super.key, required this.data});

  final BusMapData data;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    final dark = Theme.of(context).brightness == Brightness.dark;
    return CustomPaint(
      painter: _SampleMapPainter(
        data: data,
        land: dark ? const Color(0xFF1B2326) : const Color(0xFFF2EFE9),
        road: dark ? const Color(0xFF2E3A3E) : const Color(0xFFFFFFFF),
        roadEdge: dark ? const Color(0xFF263033) : const Color(0xFFDDD8CF),
        park: dark ? const Color(0xFF1F3329) : const Color(0xFFD9EAD3),
        water: dark ? const Color(0xFF15303A) : const Color(0xFFCFE3EE),
        accent: scheme.primary,
      ),
      child: const SizedBox.expand(),
    );
  }
}

class _SampleMapPainter extends CustomPainter {
  _SampleMapPainter({
    required this.data,
    required this.land,
    required this.road,
    required this.roadEdge,
    required this.park,
    required this.water,
    required this.accent,
  });

  final BusMapData data;
  final Color land, road, roadEdge, park, water, accent;

  @override
  void paint(Canvas canvas, Size size) {
    final w = size.width, h = size.height;
    canvas.drawRect(Offset.zero & size, Paint()..color = land);
    canvas.drawRRect(
      RRect.fromRectAndRadius(
        Rect.fromLTWH(w * 0.62, h * 0.08, w * 0.3, h * 0.22),
        const Radius.circular(18),
      ),
      Paint()..color = park,
    );
    final river = Path()
      ..moveTo(0, h * 0.82)
      ..quadraticBezierTo(w * 0.35, h * 0.7, w * 0.6, h * 0.9)
      ..quadraticBezierTo(w * 0.8, h * 1.02, w, h * 0.92)
      ..lineTo(w, h)
      ..lineTo(0, h)
      ..close();
    canvas.drawPath(river, Paint()..color = water);

    void street(Offset a, Offset b, double width) {
      canvas.drawLine(
        a,
        b,
        Paint()
          ..color = roadEdge
          ..strokeWidth = width + 2
          ..strokeCap = StrokeCap.round,
      );
      canvas.drawLine(
        a,
        b,
        Paint()
          ..color = road
          ..strokeWidth = width
          ..strokeCap = StrokeCap.round,
      );
    }

    for (var i = 1; i < 6; i++) {
      street(Offset(0, h * i / 6), Offset(w, h * i / 6 - 18), i == 3 ? 12 : 6);
    }
    for (var i = 1; i < 5; i++) {
      street(Offset(w * i / 5, 0), Offset(w * i / 5 + 24, h), i == 2 ? 12 : 6);
    }

    // Project the points into the box.
    final pts = [
      if (data.bus != null) data.bus!,
      if (data.stop != null) data.stop!,
      ...data.stops,
      ...data.path,
    ];
    if (pts.isEmpty) return;
    var south = pts.first.lat, north = south, west = pts.first.lng, east = west;
    for (final p in pts) {
      south = math.min(south, p.lat);
      north = math.max(north, p.lat);
      west = math.min(west, p.lng);
      east = math.max(east, p.lng);
    }
    final spanLat = math.max(north - south, 0.004), spanLng = math.max(east - west, 0.004);
    final top = 48.0, bottom = h - data.bottomInset - 48;
    Offset at(MapPoint p) => Offset(
      w * 0.16 + (p.lng - west) / spanLng * w * 0.68,
      bottom - (p.lat - south) / spanLat * math.max(bottom - top, 40),
    );

    if (data.path.length > 1) {
      final road = Path()..moveTo(at(data.path.first).dx, at(data.path.first).dy);
      for (final p in data.path.skip(1)) {
        road.lineTo(at(p).dx, at(p).dy);
      }
      canvas.drawPath(
        road,
        Paint()
          ..color = accent.withValues(alpha: 0.75)
          ..style = PaintingStyle.stroke
          ..strokeWidth = 5
          ..strokeJoin = StrokeJoin.round,
      );
    } else if (data.stops.length > 1) {
      final path = Path()..moveTo(at(data.stops.first).dx, at(data.stops.first).dy);
      for (final s in data.stops.skip(1)) {
        path.lineTo(at(s).dx, at(s).dy);
      }
      canvas.drawPath(
        path,
        Paint()
          ..color = accent.withValues(alpha: 0.55)
          ..style = PaintingStyle.stroke
          ..strokeWidth = 5
          ..strokeJoin = StrokeJoin.round,
      );
    } else if (data.bus != null && data.stop != null) {
      final a = at(data.bus!), b = at(data.stop!);
      final path = Path()
        ..moveTo(a.dx, a.dy)
        ..lineTo(a.dx, (a.dy + b.dy) / 2)
        ..lineTo(b.dx, (a.dy + b.dy) / 2)
        ..lineTo(b.dx, b.dy);
      canvas.drawPath(
        path,
        Paint()
          ..color = accent.withValues(alpha: 0.5)
          ..style = PaintingStyle.stroke
          ..strokeWidth = 5
          ..strokeJoin = StrokeJoin.round,
      );
    }

    for (final s in data.stops) {
      final o = at(s);
      canvas.drawCircle(o, 6, Paint()..color = Colors.white);
      canvas.drawCircle(
        o,
        6,
        Paint()
          ..color = accent
          ..style = PaintingStyle.stroke
          ..strokeWidth = 2.5,
      );
    }
    if (data.stop != null) {
      final o = at(data.stop!);
      canvas.drawCircle(o, 10, Paint()..color = Colors.white);
      canvas.drawCircle(
        o,
        10,
        Paint()
          ..color = accent
          ..style = PaintingStyle.stroke
          ..strokeWidth = 5,
      );
    }
    if (data.bus != null) {
      final o = at(data.bus!);
      final colour = data.busFresh ? accent : const Color(0xFFB7791F);
      canvas.drawCircle(o, 26, Paint()..color = colour.withValues(alpha: 0.18));
      canvas.drawCircle(o, 14, Paint()..color = colour);
      canvas.drawCircle(
        o,
        14,
        Paint()
          ..color = Colors.white
          ..style = PaintingStyle.stroke
          ..strokeWidth = 3,
      );
      final icon = TextPainter(
        text: TextSpan(
          text: String.fromCharCode(Icons.directions_bus_rounded.codePoint),
          style: TextStyle(
            fontSize: 16,
            fontFamily: Icons.directions_bus_rounded.fontFamily,
            package: Icons.directions_bus_rounded.fontPackage,
            color: Colors.white,
          ),
        ),
        textDirection: TextDirection.ltr,
      )..layout();
      icon.paint(canvas, o - Offset(icon.width / 2, icon.height / 2));
    }
  }

  @override
  bool shouldRepaint(covariant _SampleMapPainter old) => old.data != data;
}
