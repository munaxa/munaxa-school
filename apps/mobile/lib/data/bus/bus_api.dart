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
  const BusStopInfo({
    required this.name,
    this.id,
    this.lat,
    this.lng,
    this.pickupTime,
    this.sequence = 0,
    this.home = false,
    this.homeOfEn,
    this.homeOfAr,
  });

  /// A shared stop's id, or `home:<studentId>` for a child picked up at home.
  final String? id;
  final String name;
  final double? lat;
  final double? lng;
  final String? pickupTime;
  final int sequence;

  /// A child's home (no shared stop): the bus goes to the door (owner, 27 Dec 2026).
  final bool home;

  /// Whose home it is (the driver's list shows "Lina's home").
  final String? homeOfEn;
  final String? homeOfAr;

  bool get hasLocation => lat != null && lng != null;

  /// The child's first name for a home, in [lang].
  String? homeOf(String lang) => lang == 'ar' && (homeOfAr ?? '').isNotEmpty ? homeOfAr : homeOfEn;

  BusStopInfo withHomeOf(String? en, String? ar) => BusStopInfo(
    name: name,
    id: id,
    lat: lat,
    lng: lng,
    pickupTime: pickupTime,
    sequence: sequence,
    home: home,
    homeOfEn: en,
    homeOfAr: ar,
  );

  factory BusStopInfo.fromJson(Map<String, dynamic> json) {
    final student = json['student'] as Map<String, dynamic>?;
    return BusStopInfo(
      id: json['id'] as String?,
      name: json['name'] as String? ?? '',
      lat: (json['lat'] as num?)?.toDouble(),
      lng: (json['lng'] as num?)?.toDouble(),
      pickupTime: json['pickupTime'] as String?,
      sequence: (json['sequence'] as num?)?.toInt() ?? 0,
      home: json['home'] as bool? ?? false,
      homeOfEn: student?['firstNameEn'] as String?,
      homeOfAr: student?['firstNameAr'] as String?,
    );
  }
}

/// Where a child lives, as the school saved it (owner, 27 Dec 2026). A parent may ask to move it up
/// to [maxMoveMetres] from the school's point ([anchorLat]/[anchorLng]). Every change waits for the
/// school (owner, 29 Dec 2026): [pendingLat]/[pendingLng] is the asked place while the bus keeps
/// [lat]/[lng]. A first point with nothing approved yet has [confirmed] false.
class HomeLocation {
  const HomeLocation({
    required this.lat,
    required this.lng,
    this.anchorLat,
    this.anchorLng,
    this.confirmed = true,
    this.byParent = false,
    this.maxMoveMetres = 2000,
    this.pendingLat,
    this.pendingLng,
  });

  final double lat;
  final double lng;
  final double? anchorLat;
  final double? anchorLng;
  final bool confirmed;
  final bool byParent;
  final double maxMoveMetres;
  final double? pendingLat;
  final double? pendingLng;

  /// A change the parent sent that the school has not approved yet.
  bool get hasPending => confirmed && pendingLat != null && pendingLng != null;

  bool get hasAnchor => anchorLat != null && anchorLng != null;

  factory HomeLocation.fromJson(Map<String, dynamic> json) {
    final anchor = json['anchor'] as Map<String, dynamic>?;
    final pending = json['pending'] as Map<String, dynamic>?;
    return HomeLocation(
      pendingLat: (pending?['lat'] as num?)?.toDouble(),
      pendingLng: (pending?['lng'] as num?)?.toDouble(),
      lat: (json['lat'] as num).toDouble(),
      lng: (json['lng'] as num).toDouble(),
      anchorLat: (anchor?['lat'] as num?)?.toDouble(),
      anchorLng: (anchor?['lng'] as num?)?.toDouble(),
      confirmed: json['confirmed'] as bool? ?? true,
      byParent: json['source'] == 'PARENT',
      maxMoveMetres: (json['maxMoveMetres'] as num?)?.toDouble() ?? 2000,
    );
  }
}

/// The new home is further than allowed from the school's point.
class HomeTooFarException implements Exception {
  const HomeTooFarException(this.metres);
  final double metres;
}

/// One part of the road path: from the previous stop (or the bus) to the stop [to].
class RouteLeg {
  const RouteLeg({
    required this.to,
    required this.distanceMetres,
    required this.durationSeconds,
    required this.path,
  });

  final String to;
  final double distanceMetres;
  final double durationSeconds;

  /// (lat, lng) pairs along the road.
  final List<(double, double)> path;

  factory RouteLeg.fromJson(Map<String, dynamic> json) => RouteLeg(
    to: json['to'] as String? ?? '',
    distanceMetres: (json['distanceMetres'] as num?)?.toDouble() ?? 0,
    durationSeconds: (json['durationSeconds'] as num?)?.toDouble() ?? 0,
    path: [
      for (final p in json['path'] as List<dynamic>? ?? const [])
        if (p is List && p.length >= 2) ((p[1] as num).toDouble(), (p[0] as num).toDouble()),
    ],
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
    this.today = const [],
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

  /// What happened on the bus today (got on, at school, got off, not here), oldest first.
  final List<BusDayEvent> today;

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
      today: [
        for (final e in json['today'] as List<dynamic>? ?? const [])
          BusDayEvent.fromJson(e as Map<String, dynamic>),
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
    this.role = 'driver',
    this.marker = 'driver',
    this.driverNameEn,
    this.driverNameAr,
    this.assistantNameEn,
    this.assistantNameAr,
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

  /// `driver`: this person drives the bus. `assistant`: they tick the children on it.
  final String role;

  /// Who ticks the children on this bus: `assistant` when the bus has one, else `driver`.
  final String marker;
  final String? driverNameEn;
  final String? driverNameAr;
  final String? assistantNameEn;
  final String? assistantNameAr;

  String get name => (label == null || label!.isEmpty) ? plateNumber : label!;
  bool get isAssistant => role == 'assistant';

  /// True when this phone is the one that ticks the children.
  bool get iMark => role == marker;

  String? driverName(String lang) =>
      lang == 'ar' && (driverNameAr ?? '').isNotEmpty ? driverNameAr : driverNameEn;
  String? assistantName(String lang) =>
      lang == 'ar' && (assistantNameAr ?? '').isNotEmpty ? assistantNameAr : assistantNameEn;

  factory DriverBus.fromJson(Map<String, dynamic> json) {
    final route = json['route'] as Map<String, dynamic>?;
    final driver = json['driver'] as Map<String, dynamic>?;
    final assistant = json['assistant'] as Map<String, dynamic>?;
    String? first(Map<String, dynamic>? p, String lang) => p == null
        ? null
        : (p['firstName${lang == 'ar' ? 'Ar' : 'En'}'] as String?) ?? p['firstNameEn'] as String?;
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
      role: json['role'] as String? ?? 'driver',
      marker: json['marker'] as String? ?? 'driver',
      driverNameEn: first(driver, 'en'),
      driverNameAr: first(driver, 'ar'),
      assistantNameEn: first(assistant, 'en'),
      assistantNameAr: first(assistant, 'ar'),
    );
  }
}

/// Where a child is on a trip.
enum RiderStatus { waiting, on, off, notHere }

RiderStatus _riderStatus(String? v) => switch (v) {
  'on' => RiderStatus.on,
  'off' => RiderStatus.off,
  'not_here' => RiderStatus.notHere,
  _ => RiderStatus.waiting,
};

/// One tap kind: got on, got off, or not here.
enum MarkKind {
  on('on'),
  off('off'),
  notHere('not_here');

  const MarkKind(this.wire);
  final String wire;
}

/// One child on the driver's list.
class Rider {
  const Rider({
    required this.studentId,
    required this.firstNameEn,
    required this.lastNameEn,
    required this.firstNameAr,
    required this.lastNameAr,
    this.gradeEn,
    this.gradeAr,
    this.stop,
    this.stopId,
    this.status = RiderStatus.waiting,
    this.notRiding = false,
    this.absentToday = false,
  });

  final String studentId;
  final String firstNameEn;
  final String lastNameEn;
  final String firstNameAr;
  final String lastNameAr;
  final String? gradeEn;
  final String? gradeAr;
  final BusStopInfo? stop;
  final String? stopId;
  final RiderStatus status;

  /// The parent said the child is not riding this trip today: greyed, not counted.
  final bool notRiding;

  /// A teacher marked the child absent today (afternoon list starts them as Not here).
  final bool absentToday;

  String firstName(String lang) =>
      lang == 'ar' && firstNameAr.isNotEmpty ? firstNameAr : firstNameEn;
  String fullName(String lang) => lang == 'ar' && firstNameAr.isNotEmpty
      ? '$firstNameAr $lastNameAr'
      : '$firstNameEn $lastNameEn';
  String? grade(String lang) => lang == 'ar' && (gradeAr ?? '').isNotEmpty ? gradeAr : gradeEn;

  Rider withStatus(RiderStatus status) => Rider(
    studentId: studentId,
    firstNameEn: firstNameEn,
    lastNameEn: lastNameEn,
    firstNameAr: firstNameAr,
    lastNameAr: lastNameAr,
    gradeEn: gradeEn,
    gradeAr: gradeAr,
    stop: stop,
    stopId: stopId,
    status: status,
    notRiding: notRiding,
    absentToday: absentToday,
  );

  factory Rider.fromJson(Map<String, dynamic> json) {
    final stop = json['stop'] as Map<String, dynamic>?;
    return Rider(
      studentId: json['studentId'] as String,
      firstNameEn: json['firstNameEn'] as String? ?? '',
      lastNameEn: json['lastNameEn'] as String? ?? '',
      firstNameAr: json['firstNameAr'] as String? ?? '',
      lastNameAr: json['lastNameAr'] as String? ?? '',
      gradeEn: json['gradeEn'] as String?,
      gradeAr: json['gradeAr'] as String?,
      stop: stop == null
          ? null
          : BusStopInfo.fromJson(
              stop,
            ).withHomeOf(json['firstNameEn'] as String?, json['firstNameAr'] as String?),
      stopId: stop?['id'] as String?,
      status: _riderStatus(json['status'] as String?),
      notRiding: json['notRiding'] as bool? ?? false,
      absentToday: json['absentToday'] as bool? ?? false,
    );
  }
}

/// The children of an open trip.
class TripRiders {
  const TripRiders({
    required this.tripId,
    this.tripRound,
    this.canMark = false,
    this.riders = const [],
  });

  final String tripId;
  final int? tripRound;

  /// True when this phone ticks the children (false: the bus assistant does).
  final bool canMark;
  final List<Rider> riders;

  factory TripRiders.fromJson(Map<String, dynamic> json) {
    final trip = json['trip'] as Map<String, dynamic>? ?? const {};
    return TripRiders(
      tripId: trip['id'] as String? ?? '',
      tripRound: (trip['tripRound'] as num?)?.toInt(),
      canMark: json['canMark'] as bool? ?? false,
      riders: parseRiders(json['riders']),
    );
  }
}

List<Rider> parseRiders(Object? list) => [
  for (final r in list as List<dynamic>? ?? const []) Rider.fromJson(r as Map<String, dynamic>),
];

/// One tap waiting to be sent (kept while there is no signal).
class TripMark {
  const TripMark({
    required this.studentId,
    required this.kind,
    required this.at,
    required this.clientRef,
  });

  final String studentId;
  final MarkKind kind;
  final DateTime at;

  /// Makes a resend harmless: the server keeps one row per ref.
  final String clientRef;

  Map<String, dynamic> toJson() => {
    'studentId': studentId,
    'kind': kind.wire,
    'at': at.toUtc().toIso8601String(),
    'clientRef': clientRef,
  };
}

/// A day a parent said their child will not ride the bus.
class BusSkip {
  const BusSkip({
    required this.id,
    required this.date,
    required this.morning,
    required this.afternoon,
    this.remind = true,
  });

  final String id;

  /// The school day, "YYYY-MM-DD".
  final String date;
  final bool morning;
  final bool afternoon;
  final bool remind;

  factory BusSkip.fromJson(Map<String, dynamic> json) => BusSkip(
    id: json['id'] as String,
    date: (json['date'] as String).substring(0, 10),
    morning: json['morning'] as bool? ?? false,
    afternoon: json['afternoon'] as bool? ?? false,
    remind: json['remind'] as bool? ?? true,
  );
}

/// One thing that happened on the bus today, for the parent's "Lina today".
class BusDayEvent {
  const BusDayEvent({required this.event, required this.at, this.stop});

  /// BOARD_AM, ARRIVE_SCHOOL, BOARD_PM, ARRIVE_HOME, NOT_HERE_AM or NOT_HERE_PM.
  final String event;
  final DateTime at;
  final String? stop;

  factory BusDayEvent.fromJson(Map<String, dynamic> json) => BusDayEvent(
    event: json['event'] as String? ?? '',
    at: DateTime.parse(json['at'] as String),
    stop: json['stop'] as String?,
  );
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

  /// The children of an open trip (driver or bus assistant).
  Future<TripRiders> tripRiders(String tripId) async {
    try {
      final res = await _dio.get<Map<String, dynamic>>('/driver/trips/$tripId/riders');
      return TripRiders.fromJson(res.data ?? const {});
    } on DioException catch (e) {
      final code = e.response?.statusCode;
      if (code == 409 || code == 404) throw const TripEndedException();
      if (code == 403) throw const BusTrackingUnavailable();
      rethrow;
    }
  }

  /// Send taps; returns the list as the server now has it.
  Future<List<Rider>> sendMarks(String tripId, List<TripMark> marks) async {
    try {
      final res = await _dio.post<Map<String, dynamic>>(
        '/driver/trips/$tripId/marks',
        data: {
          'marks': [for (final m in marks) m.toJson()],
        },
      );
      return parseRiders(res.data?['riders']);
    } on DioException catch (e) {
      final code = e.response?.statusCode;
      if (code == 409 || code == 404) throw const TripEndedException();
      rethrow;
    }
  }

  /// Take back the last tap of [kind] for one child.
  Future<List<Rider>> undoMark(String tripId, String studentId, MarkKind kind) async {
    final res = await _dio.post<Map<String, dynamic>>(
      '/driver/trips/$tripId/marks/undo',
      data: {'studentId': studentId, 'kind': kind.wire},
    );
    return parseRiders(res.data?['riders']);
  }

  /// The days a parent said this child will not ride.
  Future<List<BusSkip>> skips(String studentId) async {
    final res = await _dio.get<List<dynamic>>(
      '/parent/bus/skips',
      queryParameters: {'studentId': studentId},
    );
    return [for (final j in res.data ?? const []) BusSkip.fromJson(j as Map<String, dynamic>)];
  }

  Future<void> saveSkip({
    required String studentId,
    required String date,
    required bool morning,
    required bool afternoon,
    required bool remind,
  }) async {
    await _dio.post<Map<String, dynamic>>(
      '/parent/bus/skips',
      data: {
        'studentId': studentId,
        'date': date,
        'morning': morning,
        'afternoon': afternoon,
        'remind': remind,
      },
    );
  }

  Future<void> deleteSkip(String studentId, String id) async {
    await _dio.delete<Object?>('/parent/bus/skips/$id', queryParameters: {'studentId': studentId});
  }

  /// A parent's child's home, or null when the school has none yet.
  Future<HomeLocation?> childHome(String studentId) => _guard(() async {
    final res = await _dio.get<Map<String, dynamic>>(
      '/parent/home-location',
      queryParameters: {'studentId': studentId},
    );
    final home = res.data?['home'];
    return home == null ? null : HomeLocation.fromJson(home as Map<String, dynamic>);
  });

  /// Send or move the child's home. Throws [HomeTooFarException] past the 2 km limit.
  Future<HomeLocation> saveChildHome(String studentId, double lat, double lng) async {
    try {
      final res = await _dio.put<Map<String, dynamic>>(
        '/parent/home-location',
        data: {'studentId': studentId, 'lat': lat, 'lng': lng},
      );
      return HomeLocation.fromJson(res.data!['home'] as Map<String, dynamic>);
    } on DioException catch (e) {
      final body = e.response?.data;
      if (e.response?.statusCode == 400 && body is Map && body['code'] == 'HOME_TOO_FAR') {
        throw HomeTooFarException((body['metres'] as num?)?.toDouble() ?? 0);
      }
      rethrow;
    }
  }

  /// The road path from where the bus is through [stopIds] (in order), or null when directions
  /// are off, asked too often, or no path was found.
  Future<List<RouteLeg>?> tripRoute(
    String tripId, {
    required double lat,
    required double lng,
    required List<String> stopIds,
  }) async {
    try {
      final res = await _dio.post<Map<String, dynamic>>(
        '/driver/trips/$tripId/route',
        data: {'lat': lat, 'lng': lng, 'stops': stopIds},
      );
      final route = res.data?['route'] as Map<String, dynamic>?;
      if (route == null) return null;
      return [
        for (final l in route['legs'] as List<dynamic>? ?? const [])
          RouteLeg.fromJson(l as Map<String, dynamic>),
      ];
    } on DioException {
      return null;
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
