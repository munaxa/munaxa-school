import 'dart:async';
import 'dart:math';

import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../data/bus/bus_api.dart';
import '../bus/bus_providers.dart';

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

  /// Taps waiting for signal.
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
/// no signal it waits and goes when signal returns (each tap carries a ref, so a resend is
/// harmless). The list is never locked while the bus moves (owner, 26 Dec 2026).
class DriverMarksController extends Notifier<DriverMarksState> {
  static const refreshEvery = Duration(seconds: 20);

  final List<TripMark> _queue = [];
  final _random = Random.secure();
  Timer? _timer;
  bool _sending = false;

  late BusApi _api;

  @override
  DriverMarksState build() {
    _api = ref.read(busApiProvider);
    ref.onDispose(() => _timer?.cancel());
    return const DriverMarksState();
  }

  /// Follow [tripId]: load its children, then keep sending taps and fetching the list.
  Future<void> follow(String tripId) async {
    if (state.tripId == tripId) return;
    _timer?.cancel();
    _queue.clear();
    state = DriverMarksState(tripId: tripId);
    _timer = Timer.periodic(refreshEvery, (_) => unawaited(refresh()));
    await refresh();
  }

  /// Stop following (trip ended).
  void clear() {
    _timer?.cancel();
    _timer = null;
    _queue.clear();
    state = const DriverMarksState();
  }

  Future<void> refresh() async {
    final tripId = state.tripId;
    if (tripId == null) return;
    await _flush();
    if (_queue.isNotEmpty) return; // keep what the phone shows until the taps are sent
    try {
      final out = await _api.tripRiders(tripId);
      if (state.tripId != tripId || _queue.isNotEmpty) return;
      state = state.copyWith(
        tripRound: out.tripRound,
        canMark: out.canMark,
        riders: out.riders,
        loaded: true,
      );
    } on TripEndedException {
      _timer?.cancel();
    } catch (_) {
      // No signal: keep the list as it is.
    }
  }

  String _ref() {
    final bytes = List<int>.generate(16, (_) => _random.nextInt(256));
    return 'bm-${bytes.map((b) => b.toRadixString(16).padLeft(2, '0')).join()}';
  }

  /// Tick each child in [kinds] at once (one button press), shown straight away.
  void mark(Map<String, MarkKind> kinds) {
    if (state.tripId == null || kinds.isEmpty) return;
    final now = DateTime.now();
    final batch = [
      for (final e in kinds.entries)
        TripMark(studentId: e.key, kind: e.value, at: now, clientRef: _ref()),
    ];
    _queue.addAll(batch);
    state = state.copyWith(
      riders: [
        for (final r in state.riders)
          kinds.containsKey(r.studentId) ? r.withStatus(_after(kinds[r.studentId]!)) : r,
      ],
      pending: _queue.length,
      lastBatch: batch,
    );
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

  /// Take back one child's tap of [kind].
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
    final i = _queue.lastIndexWhere((m) => m.studentId == studentId && m.kind == kind);
    if (i >= 0 && !_sending) {
      _queue.removeAt(i);
      state = state.copyWith(pending: _queue.length);
      return;
    }
    await _flush();
    try {
      final riders = await _api.undoMark(tripId, studentId, kind);
      if (state.tripId == tripId && _queue.isEmpty) state = state.copyWith(riders: riders);
    } catch (_) {
      await refresh();
    }
  }

  Future<void> _flush() async {
    final tripId = state.tripId;
    if (tripId == null || _sending || _queue.isEmpty) return;
    _sending = true;
    try {
      while (_queue.isNotEmpty && state.tripId == tripId) {
        final batch = _queue.take(100).toList();
        final riders = await _api.sendMarks(tripId, batch);
        _queue.removeRange(0, batch.length);
        state = state.copyWith(pending: _queue.length);
        if (_queue.isEmpty) state = state.copyWith(riders: riders, loaded: true);
      }
    } on TripEndedException {
      _queue.clear();
      state = state.copyWith(pending: 0);
    } on DioException catch (e) {
      // Refused as wrong (never accepted): drop it so the rest can go, then show the truth.
      final code = e.response?.statusCode;
      if (code == 400 || code == 403 || code == 422) {
        _queue.clear();
        state = state.copyWith(pending: 0);
        _sending = false;
        await refresh();
      }
    } catch (_) {
      // No signal: try again on the next tick.
    } finally {
      _sending = false;
    }
  }
}

final driverMarksProvider = NotifierProvider<DriverMarksController, DriverMarksState>(
  DriverMarksController.new,
);
