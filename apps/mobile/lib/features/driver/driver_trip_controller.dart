import 'dart:async';

import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../data/bus/bus_api.dart';
import '../../l10n/strings.dart';
import '../bus/bus_providers.dart';
import 'location_source.dart';

/// Why the driver cannot start, or why sharing stopped.
enum DriverNotice {
  none,
  permissionDenied,
  permissionForever,
  locationOff,
  startFailed,
  endedByServer,
  busy,

  /// Bus tracking is not (or no longer) allowed at this school: sharing stopped.
  unavailable,
}

/// The trip as the driver's phone sees it.
class DriverTripState {
  const DriverTripState({
    this.tripId,
    this.busId,
    this.startedAt,
    this.lastSentAt,
    this.lastFixAt,
    this.lastFix,
    this.tripRound,
    this.pending = 0,
    this.busy = false,
    this.notice = DriverNotice.none,
  });

  final String? tripId;
  final String? busId;
  final DateTime? startedAt;

  /// When the server last accepted positions.
  final DateTime? lastSentAt;

  /// When the phone last had a GPS position.
  final DateTime? lastFixAt;

  /// Where the phone last was, for the driver's own map.
  final TripPoint? lastFix;

  /// The trip being driven: 0 morning, 1 or 2 the afternoon trips (null: not known).
  final int? tripRound;

  /// Positions waiting to be sent (no signal).
  final int pending;

  /// Starting or ending right now.
  final bool busy;
  final DriverNotice notice;

  bool get onTrip => tripId != null;

  DriverTripState copyWith({
    String? tripId,
    String? busId,
    DateTime? startedAt,
    DateTime? lastSentAt,
    DateTime? lastFixAt,
    TripPoint? lastFix,
    int? tripRound,
    int? pending,
    bool? busy,
    DriverNotice? notice,
  }) => DriverTripState(
    tripId: tripId ?? this.tripId,
    busId: busId ?? this.busId,
    startedAt: startedAt ?? this.startedAt,
    lastSentAt: lastSentAt ?? this.lastSentAt,
    lastFixAt: lastFixAt ?? this.lastFixAt,
    lastFix: lastFix ?? this.lastFix,
    tripRound: tripRound ?? this.tripRound,
    pending: pending ?? this.pending,
    busy: busy ?? this.busy,
    notice: notice ?? this.notice,
  );
}

/// Runs a trip on the driver's phone: start on the server, share positions every ~10 seconds
/// (kept while there is no signal and sent when it returns), end. Stops sharing at once when
/// the server says the trip ended.
class DriverTripController extends Notifier<DriverTripState> {
  static const sendEvery = Duration(seconds: 10);

  /// Positions closer together than this are not kept (the server keeps one per 3 s at most).
  static const minGap = Duration(seconds: 8);

  /// At most this many positions wait for signal (about 2.5 hours at one per 10 s).
  static const maxPending = 900;

  final List<TripPoint> _buffer = [];
  StreamSubscription<TripPoint>? _sub;
  Timer? _timer;
  bool _sending = false;

  late BusApi _api;
  late LocationSource _location;

  @override
  DriverTripState build() {
    // read, not watch: a rebuild mid-trip would reset the state and stop sharing.
    _api = ref.read(busApiProvider);
    _location = ref.read(locationSourceProvider);
    ref.onDispose(_stopSharing);
    return const DriverTripState();
  }

  /// Start a new trip (or continue this driver's open trip) on [busId].
  Future<void> start(String busId, {int? tripRound}) async {
    if (state.busy || state.onTrip) return;
    state = DriverTripState(busId: busId, tripRound: tripRound, busy: true);
    final access = await _location.request();
    if (access != LocationAccess.granted) {
      state = DriverTripState(
        notice: switch (access) {
          LocationAccess.serviceOff => DriverNotice.locationOff,
          LocationAccess.deniedForever => DriverNotice.permissionForever,
          _ => DriverNotice.permissionDenied,
        },
      );
      return;
    }
    final ({String id, DateTime startedAt}) trip;
    try {
      trip = await _api.startTrip(busId, tripRound: tripRound);
    } on DioException catch (e) {
      state = DriverTripState(
        notice: switch (e.response?.statusCode) {
          409 => DriverNotice.busy,
          403 => DriverNotice.unavailable,
          _ => DriverNotice.startFailed,
        },
      );
      return;
    } catch (_) {
      state = const DriverTripState(notice: DriverNotice.startFailed);
      return;
    }
    state = DriverTripState(
      tripId: trip.id,
      busId: busId,
      tripRound: tripRound,
      startedAt: trip.startedAt.toLocal(),
    );
    final s = ref.read(stringsProvider);
    _sub = _location
        .start(
          notificationTitle: s.t('driver.notificationTitle'),
          notificationText: s.t('driver.notificationText'),
        )
        .listen(
          _onPoint,
          // Location switched off or taken away mid-trip: say so; the trip stays open and
          // sharing resumes when positions come back.
          onError: (_) => state = state.copyWith(notice: DriverNotice.locationOff),
        );
    _timer = Timer.periodic(sendEvery, (_) => flush());
  }

  void _onPoint(TripPoint p) {
    if (_buffer.isNotEmpty && p.at.difference(_buffer.last.at) < minGap) return;
    _buffer.add(p);
    if (state.notice == DriverNotice.locationOff) dismissNotice();
    if (_buffer.length > maxPending) _buffer.removeRange(0, _buffer.length - maxPending);
    state = state.copyWith(lastFixAt: p.at, lastFix: p, pending: _buffer.length);
    // The first position goes at once, so families see the bus straight away.
    if (state.lastSentAt == null) unawaited(flush());
  }

  /// Send what is waiting. Safe to call at any time.
  Future<void> flush() async {
    final tripId = state.tripId;
    if (tripId == null || _sending || _buffer.isEmpty) return;
    _sending = true;
    try {
      while (_buffer.isNotEmpty && state.tripId == tripId) {
        final batch = _buffer.take(BusApi.maxPointsPerUpload).toList();
        await _api.sendPoints(tripId, batch);
        _buffer.removeRange(0, batch.length);
        state = state.copyWith(lastSentAt: DateTime.now(), pending: _buffer.length);
      }
    } on TripEndedException {
      await _stopSharing();
      state = const DriverTripState(notice: DriverNotice.endedByServer);
    } on BusTrackingUnavailable {
      // Refused, not offline: keeping GPS on would share nothing and drain the battery.
      await _stopSharing();
      state = const DriverTripState(notice: DriverNotice.unavailable);
    } on DioException catch (e) {
      // The server refused this batch as malformed (it never will be accepted): drop it so the
      // rest can go. Anything else (no signal, server busy) keeps the positions for the next tick.
      final status = e.response?.statusCode;
      if (status == 400 || status == 422) {
        final dropped = _buffer.length < BusApi.maxPointsPerUpload
            ? _buffer.length
            : BusApi.maxPointsPerUpload;
        _buffer.removeRange(0, dropped);
        state = state.copyWith(pending: _buffer.length);
      }
    } catch (_) {
      // No signal: keep the positions and try again on the next tick.
    } finally {
      _sending = false;
    }
  }

  /// End the trip: send what is waiting, tell the server, stop sharing.
  Future<void> end() async {
    final tripId = state.tripId;
    if (tripId == null || state.busy) return;
    state = state.copyWith(busy: true);
    await flush();
    await _stopSharing();
    try {
      await _api.endTrip(tripId);
    } catch (_) {
      // The server ends it by itself after 3 hours, and refuses positions from then on.
    }
    state = const DriverTripState();
  }

  void dismissNotice() => state = DriverTripState(
    tripId: state.tripId,
    busId: state.busId,
    startedAt: state.startedAt,
    lastSentAt: state.lastSentAt,
    lastFixAt: state.lastFixAt,
    lastFix: state.lastFix,
    tripRound: state.tripRound,
    pending: state.pending,
  );

  Future<void> _stopSharing() async {
    _timer?.cancel();
    _timer = null;
    await _sub?.cancel();
    _sub = null;
    _buffer.clear();
    await _location.stop();
  }
}

final driverTripProvider = NotifierProvider<DriverTripController, DriverTripState>(
  DriverTripController.new,
);

/// The driver's home (their buses and any open trip).
final driverHomeProvider = FutureProvider<DriverHome>((ref) async {
  return ref.watch(busApiProvider).driverHome();
});
