import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../data/bus/bus_api.dart';
import '../bus/bus_map.dart';
import '../bus/bus_providers.dart';

/// Road directions inside the Driver app (owner, 27 Dec 2026): the road path from the bus to the
/// stops still ahead, drawn on Munaxa's own map. The phone asks the school once for all the stops
/// ahead and again only when the bus leaves the path or the stops change, never more than once
/// every [minGap] (each path is a small charge).
class DriverDirectionsState {
  const DriverDirectionsState({this.tripId, this.legs = const []});

  final String? tripId;

  /// What is left of the path: one leg per stop ahead, the next stop first.
  final List<RouteLeg> legs;

  RouteLeg? get next => legs.isEmpty ? null : legs.first;

  /// The whole remaining path, for the map.
  List<MapPoint> get path => [
    for (final leg in legs)
      for (final p in leg.path) MapPoint(p.$1, p.$2),
  ];
}

/// Further than this from the path, the bus took another road: ask for a new path.
const offPathMetres = 250.0;

/// At least this long between two asks.
const minGap = Duration(seconds: 25);

class DriverDirectionsController extends Notifier<DriverDirectionsState> {
  DateTime? _askedAt;
  bool _asking = false;

  /// Fixed clock for tests.
  DateTime Function() clock = DateTime.now;

  @override
  DriverDirectionsState build() => const DriverDirectionsState();

  void clear() {
    _askedAt = null;
    state = const DriverDirectionsState();
  }

  /// Called with each new position: keeps the path to [ahead] (in order) up to date.
  Future<void> update({
    required String tripId,
    required MapPoint at,
    required List<BusStopInfo> ahead,
  }) async {
    final keys = [
      for (final st in ahead)
        if (st.hasLocation && st.id != null) st.id!,
    ].take(20).toList();
    if (state.tripId != tripId) {
      _askedAt = null;
      state = DriverDirectionsState(tripId: tripId);
    }
    if (keys.isEmpty) {
      if (state.legs.isNotEmpty) state = DriverDirectionsState(tripId: tripId);
      return;
    }
    // Stops already done drop off the front of the path.
    var legs = state.legs;
    while (legs.isNotEmpty && !keys.contains(legs.first.to)) {
      legs = legs.sublist(1);
    }
    if (legs.length != state.legs.length) state = DriverDirectionsState(tripId: tripId, legs: legs);

    final sameStops =
        legs.length == keys.length && [for (final l in legs) l.to].join('|') == keys.join('|');
    if (sameStops && !_offPath(at, legs.first)) return;
    final now = clock();
    if (_asking || (_askedAt != null && now.difference(_askedAt!) < minGap)) return;
    _asking = true;
    _askedAt = now;
    try {
      final fresh = await ref
          .read(busApiProvider)
          .tripRoute(tripId, lat: at.lat, lng: at.lng, stopIds: keys);
      if (fresh != null && state.tripId == tripId) {
        state = DriverDirectionsState(tripId: tripId, legs: fresh);
      }
    } finally {
      _asking = false;
    }
  }

  bool _offPath(MapPoint at, RouteLeg leg) {
    if (leg.path.isEmpty) return true;
    var best = double.infinity;
    for (final p in leg.path) {
      final d = distanceMetres(at, MapPoint(p.$1, p.$2));
      if (d < best) best = d;
      if (best <= offPathMetres) return false;
    }
    return true;
  }
}

final driverDirectionsProvider =
    NotifierProvider<DriverDirectionsController, DriverDirectionsState>(
      DriverDirectionsController.new,
    );
