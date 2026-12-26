import 'package:dio/dio.dart';

/// A bus position the server last received during a trip.
class LivePosition {
  const LivePosition({
    required this.lat,
    required this.lng,
    required this.at,
    required this.fresh,
    this.heading,
  });

  final double lat;
  final double lng;
  final double? heading;
  final DateTime at;

  /// False when the driver's phone has not reported for a while (no signal).
  final bool fresh;

  factory LivePosition.fromJson(Map<String, dynamic> json) => LivePosition(
    lat: (json['lat'] as num).toDouble(),
    lng: (json['lng'] as num).toDouble(),
    heading: (json['heading'] as num?)?.toDouble(),
    at: DateTime.parse(json['at'] as String),
    fresh: json['fresh'] as bool? ?? false,
  );
}

/// An open trip: the only time a bus's position is shared.
class LiveTrip {
  const LiveTrip({required this.id, required this.startedAt, this.tripRound, this.position});

  final String id;
  final int? tripRound;
  final DateTime startedAt;
  final LivePosition? position;

  factory LiveTrip.fromJson(Map<String, dynamic> json) => LiveTrip(
    id: json['tripId'] as String,
    tripRound: (json['tripRound'] as num?)?.toInt(),
    startedAt: DateTime.parse(json['startedAt'] as String),
    position: json['position'] == null
        ? null
        : LivePosition.fromJson(json['position'] as Map<String, dynamic>),
  );
}

/// A pickup point on a route.
class BusStopInfo {
  const BusStopInfo({required this.name, this.lat, this.lng, this.pickupTime, this.sequence = 0});

  final String name;
  final double? lat;
  final double? lng;
  final String? pickupTime;
  final int sequence;

  bool get hasLocation => lat != null && lng != null;

  factory BusStopInfo.fromJson(Map<String, dynamic> json) => BusStopInfo(
    name: json['name'] as String? ?? '',
    lat: (json['lat'] as num?)?.toDouble(),
    lng: (json['lng'] as num?)?.toDouble(),
    pickupTime: json['pickupTime'] as String?,
    sequence: (json['sequence'] as num?)?.toInt() ?? 0,
  );
}

/// A bus as a family sees it: plate, label and (during a trip they ride) its position.
class FamilyBus {
  const FamilyBus({required this.plateNumber, this.label, this.trip});

  final String plateNumber;
  final String? label;
  final LiveTrip? trip;

  String get name => (label == null || label!.isEmpty) ? plateNumber : label!;

  factory FamilyBus.fromJson(Map<String, dynamic> json) => FamilyBus(
    plateNumber: json['plateNumber'] as String? ?? '',
    label: json['label'] as String?,
    trip: json['trip'] == null ? null : LiveTrip.fromJson(json['trip'] as Map<String, dynamic>),
  );
}

/// `tripRound` of a morning trip; 1 and 2 are the afternoon 1st and 2nd trips.
const morningTrip = 0;

/// What a parent (for one child) or a student sees: route, stop and the bus.
class FamilyBusView {
  const FamilyBusView({
    required this.assigned,
    this.routeName,
    this.morningTime,
    this.round1Time,
    this.round2Time,
    this.tripRound,
    this.stop,
    this.buses = const [],
  });

  final bool assigned;
  final String? routeName;

  /// The morning trip: one trip that carries every student on the route.
  final String? morningTime;

  /// The afternoon 1st and 2nd trips.
  final String? round1Time;
  final String? round2Time;

  /// The afternoon trip this child rides: 1, 2, 3 (both) or null.
  final int? tripRound;
  final BusStopInfo? stop;
  final List<FamilyBus> buses;

  /// The bus that is on a trip now, if any.
  FamilyBus? get liveBus {
    for (final bus in buses) {
      if (bus.trip != null) return bus;
    }
    return null;
  }

  factory FamilyBusView.fromJson(Map<String, dynamic> json) {
    if (json['assigned'] != true) return const FamilyBusView(assigned: false);
    final route = json['route'] as Map<String, dynamic>? ?? const {};
    return FamilyBusView(
      assigned: true,
      routeName: route['name'] as String?,
      morningTime: route['morningTime'] as String?,
      round1Time: route['round1Time'] as String?,
      round2Time: route['round2Time'] as String?,
      tripRound: (json['tripRound'] as num?)?.toInt(),
      stop: json['stop'] == null
          ? null
          : BusStopInfo.fromJson(json['stop'] as Map<String, dynamic>),
      buses: [
        for (final b in json['buses'] as List<dynamic>? ?? const [])
          FamilyBus.fromJson(b as Map<String, dynamic>),
      ],
    );
  }
}

/// One bus assigned to the signed-in driver.
class DriverBus {
  const DriverBus({
    required this.id,
    required this.plateNumber,
    this.label,
    this.tripRound,
    this.routeName,
    this.morningTime,
    this.round1Time,
    this.round2Time,
    this.stops = const [],
    this.trip,
    this.busyWithOtherDriver = false,
  });

  final String id;
  final String plateNumber;
  final String? label;

  /// The afternoon trip this bus serves: 1, 2, or null for both.
  final int? tripRound;
  final String? routeName;

  /// The morning trip time, then the afternoon 1st and 2nd trip times ("HH:MM").
  final String? morningTime;
  final String? round1Time;
  final String? round2Time;
  final List<BusStopInfo> stops;
  final LiveTrip? trip;
  final bool busyWithOtherDriver;

  String get name => (label == null || label!.isEmpty) ? plateNumber : label!;

  factory DriverBus.fromJson(Map<String, dynamic> json) {
    final route = json['route'] as Map<String, dynamic>?;
    return DriverBus(
      id: json['id'] as String,
      plateNumber: json['plateNumber'] as String? ?? '',
      label: json['label'] as String?,
      tripRound: (json['tripRound'] as num?)?.toInt(),
      routeName: route?['name'] as String?,
      morningTime: route?['morningTime'] as String?,
      round1Time: route?['round1Time'] as String?,
      round2Time: route?['round2Time'] as String?,
      stops: [
        for (final s in route?['stops'] as List<dynamic>? ?? const [])
          BusStopInfo.fromJson(s as Map<String, dynamic>),
      ],
      trip: json['trip'] == null ? null : LiveTrip.fromJson(json['trip'] as Map<String, dynamic>),
      busyWithOtherDriver: json['busyWithOtherDriver'] as bool? ?? false,
    );
  }
}

/// The driver's home: their name and bus(es).
class DriverHome {
  const DriverHome({
    required this.firstNameEn,
    required this.lastNameEn,
    required this.firstNameAr,
    required this.lastNameAr,
    required this.buses,
  });

  final String firstNameEn;
  final String lastNameEn;
  final String firstNameAr;
  final String lastNameAr;
  final List<DriverBus> buses;

  String firstName(String lang) => lang == 'ar' ? firstNameAr : firstNameEn;

  factory DriverHome.fromJson(Map<String, dynamic> json) {
    final d = json['driver'] as Map<String, dynamic>? ?? const {};
    return DriverHome(
      firstNameEn: d['firstNameEn'] as String? ?? '',
      lastNameEn: d['lastNameEn'] as String? ?? '',
      firstNameAr: d['firstNameAr'] as String? ?? '',
      lastNameAr: d['lastNameAr'] as String? ?? '',
      buses: [
        for (final b in json['buses'] as List<dynamic>? ?? const [])
          DriverBus.fromJson(b as Map<String, dynamic>),
      ],
    );
  }
}

/// One position the driver's phone took.
class TripPoint {
  const TripPoint({
    required this.lat,
    required this.lng,
    required this.at,
    this.accuracy,
    this.speed,
    this.heading,
  });

  final double lat;
  final double lng;
  final DateTime at;
  final double? accuracy;
  final double? speed;
  final double? heading;

  Map<String, dynamic> toJson() => {
    'lat': lat,
    'lng': lng,
    'at': at.toUtc().toIso8601String(),
    if (accuracy != null && accuracy! >= 0) 'accuracy': accuracy,
    if (speed != null && speed! >= 0 && speed! <= 100) 'speed': speed,
    if (heading != null && heading! >= 0 && heading! <= 360) 'heading': heading,
  };
}

/// The trip ended on the server (office, automatic stop, or bus moved to another driver):
/// the phone must stop sharing.
class TripEndedException implements Exception {
  const TripEndedException();
}

/// Bus tracking is not turned on for this school (or this account may not use it).
class BusTrackingUnavailable implements Exception {
  const BusTrackingUnavailable();
}

/// The School API for live bus tracking.
class BusApi {
  BusApi(this._dio);

  final Dio _dio;

  /// Most points sent in one request (the server accepts up to 120).
  static const maxPointsPerUpload = 100;

  Future<T> _guard<T>(Future<T> Function() call) async {
    try {
      return await call();
    } on DioException catch (e) {
      if (e.response?.statusCode == 403) throw const BusTrackingUnavailable();
      rethrow;
    }
  }

  /// A parent's view of one child's bus.
  Future<FamilyBusView> childBus(String studentId) => _guard(() async {
    final res = await _dio.get<Map<String, dynamic>>(
      '/parent/bus',
      queryParameters: {'studentId': studentId},
    );
    return FamilyBusView.fromJson(res.data ?? const {});
  });

  /// A student's view of their own bus.
  Future<FamilyBusView> myBus() => _guard(() async {
    final res = await _dio.get<Map<String, dynamic>>('/me/bus');
    return FamilyBusView.fromJson(res.data ?? const {});
  });

  Future<DriverHome> driverHome() => _guard(() async {
    final res = await _dio.get<Map<String, dynamic>>('/driver/me');
    return DriverHome.fromJson(res.data ?? const {});
  });

  /// Start (or resume this driver's open) trip. Returns its id and when it started.
  Future<({String id, DateTime startedAt})> startTrip(String busId, {int? tripRound}) async {
    final res = await _dio.post<Map<String, dynamic>>(
      '/driver/trips',
      data: {'busId': busId, if (tripRound != null) 'tripRound': tripRound},
    );
    return (
      id: res.data!['id'] as String,
      startedAt: DateTime.parse(res.data!['startedAt'] as String),
    );
  }

  /// Send positions. Throws [TripEndedException] when the server says the trip is over.
  Future<void> sendPoints(String tripId, List<TripPoint> points) async {
    try {
      await _dio.post<Map<String, dynamic>>(
        '/driver/trips/$tripId/points',
        data: {
          'points': [for (final p in points) p.toJson()],
        },
      );
    } on DioException catch (e) {
      final code = e.response?.statusCode;
      if (code == 409 || code == 404) throw const TripEndedException();
      // Bus tracking is no longer allowed (the school's plan, its switch, or this driver's role).
      if (code == 403) throw const BusTrackingUnavailable();
      rethrow;
    }
  }

  Future<void> endTrip(String tripId) async {
    try {
      await _dio.post<Map<String, dynamic>>('/driver/trips/$tripId/end');
    } on DioException catch (e) {
      if (e.response?.statusCode == 404) return;
      rethrow;
    }
  }
}
