import 'dart:async';
import 'dart:convert';
import 'dart:math';

import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';

import '../../data/bus/bus_api.dart';
import '../bus/bus_providers.dart';

/// One tap, or one undo, waiting to be sent. Kept on the phone so taps made with no signal are
/// not lost when the app closes or the trip ends (security review M-1).
class PendingBusOp {
  const PendingBusOp({
    required this.tripId,
    required this.studentId,
    required this.kind,
    required this.at,
    required this.clientRef,
    this.undo = false,
  });

  final String tripId;
  final String studentId;
  final MarkKind kind;
  final DateTime at;
  final String clientRef;

  /// True: take back this child's tap of [kind].
  final bool undo;

  TripMark get mark => TripMark(studentId: studentId, kind: kind, at: at, clientRef: clientRef);

  Map<String, dynamic> toJson() => {
    'tripId': tripId,
    'studentId': studentId,
    'kind': kind.wire,
    'at': at.toUtc().toIso8601String(),
    'clientRef': clientRef,
    'undo': undo,
  };

  static PendingBusOp? fromJson(Map<String, dynamic> j) {
    final kind = MarkKind.values.where((k) => k.wire == j['kind']).firstOrNull;
    final at = DateTime.tryParse(j['at'] as String? ?? '');
    if (kind == null || at == null) return null;
    return PendingBusOp(
      tripId: j['tripId'] as String,
      studentId: j['studentId'] as String,
      kind: kind,
      at: at,
      clientRef: j['clientRef'] as String,
      undo: j['undo'] as bool? ?? false,
    );
  }
}

/// Where waiting taps are kept between app starts.
class BusOpStore {
  BusOpStore([FlutterSecureStorage? storage]) : _storage = storage ?? const FlutterSecureStorage();

  final FlutterSecureStorage _storage;
  static const _key = 'munaxa.bus.marks.queue';

  Future<List<PendingBusOp>> load() async {
    try {
      final raw = await _storage.read(key: _key);
      if (raw == null || raw.isEmpty) return [];
      return (jsonDecode(raw) as List<dynamic>)
          .cast<Map<String, dynamic>>()
          .map(PendingBusOp.fromJson)
          .whereType<PendingBusOp>()
          .toList();
    } catch (_) {
      return [];
    }
  }

  Future<void> save(List<PendingBusOp> ops) async {
    try {
      await _storage.write(key: _key, value: jsonEncode([for (final o in ops) o.toJson()]));
    } catch (_) {
      // Storage not available (tests): the queue still works in memory.
    }
  }
}

final busOpStoreProvider = Provider<BusOpStore>((ref) => BusOpStore());

/// The student list of one open trip, as the phone that ticks the children sees it.
class DriverMarksState {
  const DriverMarksState({
    this.tripId,
    this.tripRound,
    this.canMark = false,
    this.riders = const [],
    this.loaded = false,
    this.pending = 0,
    this.lastBatch = const [],
  });

  final String? tripId;
  final int? tripRound;

  /// True when this phone ticks the children (false: the bus assistant does).
  final bool canMark;
  final List<Rider> riders;
  final bool loaded;

  /// Taps (and undos) waiting for signal.
  final int pending;

  /// The last taps made with one button, so they can be undone together.
  final List<TripMark> lastBatch;

  DriverMarksState copyWith({
    int? tripRound,
    bool? canMark,
    List<Rider>? riders,
    bool? loaded,
    int? pending,
    List<TripMark>? lastBatch,
  }) => DriverMarksState(
    tripId: tripId,
    tripRound: tripRound ?? this.tripRound,
    canMark: canMark ?? this.canMark,
    riders: riders ?? this.riders,
    loaded: loaded ?? this.loaded,
    pending: pending ?? this.pending,
    lastBatch: lastBatch ?? this.lastBatch,
  );
}

/// Ticks children on, off or not here. A tap shows at once and is sent in the background; with
/// no signal it waits (on the phone, across app starts and after the trip ends) and goes when
/// signal returns. Each tap carries a ref, so a resend is harmless. The list is never locked
/// while the bus moves (owner, 26 Dec 2026).
class DriverMarksController extends Notifier<DriverMarksState> {
  static const refreshEvery = Duration(seconds: 20);

  final List<PendingBusOp> _queue = [];
  final Set<String> _inFlight = {};
  final _random = Random.secure();
  Timer? _timer;
  bool _sending = false;

  late BusApi _api;
  late BusOpStore _store;

  @override
  DriverMarksState build() {
    _api = ref.read(busApiProvider);
    _store = ref.read(busOpStoreProvider);
    ref.onDispose(() => _timer?.cancel());
    unawaited(_restore());
    return const DriverMarksState();
  }

  Future<void> _restore() async {
    final saved = await _store.load();
    if (saved.isEmpty) return;
    final refs = {for (final o in _queue) o.clientRef};
    _queue.insertAll(0, saved.where((o) => !refs.contains(o.clientRef)));
    _changed();
    _ensureTimer();
    unawaited(_flush());
  }

  int _pendingFor(String? tripId) => _queue.where((o) => o.tripId == tripId).length;

  void _changed() {
    unawaited(_store.save(List.of(_queue)));
    state = state.copyWith(pending: _pendingFor(state.tripId));
  }

  void _ensureTimer() {
    _timer ??= Timer.periodic(refreshEvery, (_) => unawaited(refresh()));
  }

  /// Follow [tripId]: load its children, then keep sending taps and fetching the list.
  Future<void> follow(String tripId) async {
    if (state.tripId == tripId) return;
    state = DriverMarksState(tripId: tripId, pending: _pendingFor(tripId));
    _ensureTimer();
    await refresh();
  }

  /// Stop following (trip ended). Taps still waiting keep going until they are sent.
  void clear() {
    state = const DriverMarksState();
    if (_queue.isEmpty) {
      _timer?.cancel();
      _timer = null;
    } else {
      unawaited(_flush());
    }
  }

  /// Send what is waiting now (before ending a trip).
  Future<void> flushNow() => _flush();

  Future<void> refresh() async {
    await _flush();
    final tripId = state.tripId;
    if (tripId == null) {
      if (_queue.isEmpty) {
        _timer?.cancel();
        _timer = null;
      }
      return;
    }
    if (_pendingFor(tripId) > 0) return; // keep what the phone shows until the taps are sent
    try {
      final out = await _api.tripRiders(tripId);
      if (state.tripId != tripId || _pendingFor(tripId) > 0) return;
      state = state.copyWith(
        tripRound: out.tripRound,
        canMark: out.canMark,
        riders: out.riders,
        loaded: true,
      );
    } catch (_) {
      // No signal, or the trip ended: keep the list as it is.
    }
  }

  String _ref() {
    final bytes = List<int>.generate(16, (_) => _random.nextInt(256));
    return 'bm-${bytes.map((b) => b.toRadixString(16).padLeft(2, '0')).join()}';
  }

  /// Tick each child in [kinds] at once (one button press), shown straight away.
  void mark(Map<String, MarkKind> kinds) {
    final tripId = state.tripId;
    if (tripId == null || kinds.isEmpty) return;
    final now = DateTime.now();
    final ops = [
      for (final e in kinds.entries)
        PendingBusOp(tripId: tripId, studentId: e.key, kind: e.value, at: now, clientRef: _ref()),
    ];
    _queue.addAll(ops);
    state = state.copyWith(
      riders: [
        for (final r in state.riders)
          kinds.containsKey(r.studentId) ? r.withStatus(_after(kinds[r.studentId]!)) : r,
      ],
      lastBatch: [for (final o in ops) o.mark],
    );
    _changed();
    _ensureTimer();
    unawaited(_flush());
  }

  static RiderStatus _after(MarkKind k) => switch (k) {
    MarkKind.on => RiderStatus.on,
    MarkKind.off => RiderStatus.off,
    MarkKind.notHere => RiderStatus.notHere,
  };

  /// Take back the last button press.
  Future<void> undoLast() async {
    final batch = state.lastBatch;
    state = state.copyWith(lastBatch: const []);
    for (final m in batch.reversed) {
      await undo(m.studentId, m.kind);
    }
  }

  /// Take back one child's tap of [kind]. With no signal the undo waits like a tap.
  Future<void> undo(String studentId, MarkKind kind) async {
    final tripId = state.tripId;
    if (tripId == null) return;
    final back = switch (kind) {
      MarkKind.off => RiderStatus.on,
      _ => RiderStatus.waiting,
    };
    state = state.copyWith(
      riders: [for (final r in state.riders) r.studentId == studentId ? r.withStatus(back) : r],
    );
    // Not sent yet: drop it from the queue and the server never hears of it.
    final i = _queue.lastIndexWhere(
      (o) =>
          !o.undo &&
          o.tripId == tripId &&
          o.studentId == studentId &&
          o.kind == kind &&
          !_inFlight.contains(o.clientRef),
    );
    if (i >= 0) {
      _queue.removeAt(i);
      _changed();
      return;
    }
    _queue.add(
      PendingBusOp(
        tripId: tripId,
        studentId: studentId,
        kind: kind,
        at: DateTime.now(),
        clientRef: _ref(),
        undo: true,
      ),
    );
    _changed();
    _ensureTimer();
    await _flush();
  }

  void _drop(bool Function(PendingBusOp o) test) {
    _queue.removeWhere(test);
    _changed();
  }

  /// Send waiting taps in order: runs of taps for one trip in one request, undos one by one.
  Future<void> _flush() async {
    if (_sending || _queue.isEmpty) return;
    _sending = true;
    var stale = false;
    try {
      while (_queue.isNotEmpty) {
        final first = _queue.first;
        final batch = first.undo
            ? [first]
            : _queue.takeWhile((o) => !o.undo && o.tripId == first.tripId).take(100).toList();
        _inFlight.addAll(batch.map((o) => o.clientRef));
        try {
          final riders = first.undo
              ? await _api.undoMark(first.tripId, first.studentId, first.kind)
              : await _api.sendMarks(first.tripId, [for (final o in batch) o.mark]);
          final sent = {for (final o in batch) o.clientRef};
          _drop((o) => sent.contains(o.clientRef));
          if (state.tripId == first.tripId && _pendingFor(first.tripId) == 0) {
            state = state.copyWith(riders: riders, loaded: true);
          }
        } on TripEndedException {
          // Ended too long ago (or gone): these can never be stored.
          _drop((o) => o.tripId == first.tripId);
        } on DioException catch (e) {
          final code = e.response?.statusCode;
          // No signal, server busy, or signed out for now: keep it for the next try.
          if (code == null || code >= 500 || const {401, 408, 429}.contains(code)) rethrow;
          // Refused for good (malformed, not the one who ticks, undo no longer fits): drop this
          // one request so the rest can go, then show what the server has.
          final refused = {for (final o in batch) o.clientRef};
          _drop((o) => refused.contains(o.clientRef));
          if (state.tripId == first.tripId) stale = true;
        } finally {
          _inFlight.removeAll(batch.map((o) => o.clientRef));
        }
      }
    } catch (_) {
      // No signal: try again on the next tick.
    } finally {
      _sending = false;
    }
    if (stale && _queue.isEmpty && state.tripId != null) unawaited(refresh());
  }
}

final driverMarksProvider = NotifierProvider<DriverMarksController, DriverMarksState>(
  DriverMarksController.new,
);
