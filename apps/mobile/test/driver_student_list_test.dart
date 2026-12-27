import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:intl/date_symbol_data_local.dart';
import 'package:munaxa_mobile/core/config/flavor.dart';
import 'package:munaxa_mobile/data/bus/bus_api.dart';
import 'package:munaxa_mobile/features/driver/driver_shell.dart';
import 'package:munaxa_mobile/features/driver/driver_students.dart';
import 'package:munaxa_mobile/features/driver/driver_trip_controller.dart';

import 'support/bus_fakes.dart';

class _FixedTrip extends DriverTripController {
  _FixedTrip(this.fixed);
  final DriverTripState fixed;
  @override
  DriverTripState build() => fixed;
}

List<Rider> _riders(Map<String, dynamic> json) => parseRiders(json['riders']);

void main() {
  setUpAll(() async {
    await initializeDateFormatting('en');
  });

  setUp(() {
    AppConfig.init(
      const AppConfig(
        flavor: Flavor.driver,
        appName: 'Munaxa Driver',
        apiBaseUrl: 'http://school.test/api/v1',
      ),
    );
  });

  group('which card shows', () {
    test('morning: the first stop with children still waiting, not-riding child greyed', () {
      final stage = riderStage(_riders(tripRiders()), 0, {});
      expect(stage.kind, StageKind.pickup);
      expect(stage.stopName, 'Sweifieh Circle');
      expect(stage.stopIndex, 3);
      expect(stage.riders.map((r) => r.firstNameEn), ['Lina', 'Omar', 'Sara', 'Huda']);
      expect(stage.riders.last.notRiding, isTrue);
      expect(busCount(_riders(tripRiders())), (on: 3, of: 7));
    });

    test('morning: everyone picked up, so the school drop-off', () {
      final riders = [
        for (final r in _riders(tripRiders()))
          r.status == RiderStatus.waiting ? r.withStatus(RiderStatus.on) : r,
      ];
      final stage = riderStage(riders, 0, {});
      expect(stage.kind, StageKind.schoolDropoff);
      expect(stage.kindAll, MarkKind.off);
      expect(stage.riders.length, 6);
    });

    test('afternoon: who is on the bus at school, then drop-offs from the far end', () {
      final riders = _riders(tripRiders(round: 1));
      final board = riderStage(riders, 1, {});
      expect(board.kind, StageKind.schoolBoarding);
      expect(board.riders.where((r) => !r.notRiding).length, 7);
      final on = [for (final r in riders) r.notRiding ? r : r.withStatus(RiderStatus.on)];
      final drop = riderStage(on, 1, {});
      expect(drop.kind, StageKind.dropoff);
      expect(drop.stopName, 'Sweifieh Circle');
      // A child who stayed on does not hold the list at a stop already done.
      final next = riderStage(on, 1, {'stop-3'});
      expect(next.stopName, 'Mecca Street');
      final last = riderStage(on, 1, {'stop-1', 'stop-2', 'stop-3'});
      expect(last.kind, StageKind.stillOn);
    });
  });

  testWidgets('the driver taps a missing child, then one button ticks the stop', (tester) async {
    tester.view.physicalSize = const Size(1170, 2532);
    tester.view.devicePixelRatio = 3;
    addTearDown(tester.view.reset);
    final now = DateTime(2026, 12, 27, 7, 15);
    final fake = FakeBusSchool({
      '/driver/me': (_) => (200, driverHome(round: null)),
      '/driver/trips/t1/riders': (_) => (200, tripRiders()),
      '/driver/trips/t1/marks': (_) => (201, {'riders': tripRiders()['riders'], 'saved': 3}),
    });
    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          ...busOverrides(fake),
          driverTripProvider.overrideWith(
            () => _FixedTrip(
              DriverTripState(
                tripId: 't1',
                busId: 'bus-7',
                tripRound: 0,
                startedAt: now.subtract(const Duration(minutes: 20)),
                lastSentAt: now,
                lastFixAt: now,
              ),
            ),
          ),
        ],
        child: MaterialApp(home: DriverShell(now: now)),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.text('Sweifieh Circle'), findsWidgets);
    expect(find.text('All 3 got on'), findsOneWidget);
    expect(find.text('Not riding today'), findsWidgets);
    // End trip waits below the list while a stop is on the card.
    await tester.tap(find.text('Omar Khalil').first);
    await tester.pump();
    expect(find.text('2 got on · Omar not here'), findsOneWidget);
    await tester.ensureVisible(find.text('2 got on · Omar not here'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('2 got on · Omar not here'));
    await tester.pumpAndSettle();
    final sent = fake.requests.lastWhere((r) => r.path == '/driver/trips/t1/marks');
    final marks = ((sent.data as Map)['marks'] as List).cast<Map<String, dynamic>>();
    expect(
      {for (final m in marks) m['studentId']: m['kind']},
      {'s5': 'on', 's6': 'not_here', 's7': 'on'},
    );
    expect(marks.every((m) => (m['clientRef'] as String).length <= 80), isTrue);
    await tester.pumpWidget(const SizedBox());
  });

  testWidgets('a driver with a bus assistant only drives', (tester) async {
    tester.view.physicalSize = const Size(1170, 2532);
    tester.view.devicePixelRatio = 3;
    addTearDown(tester.view.reset);
    final now = DateTime(2026, 12, 27, 7, 15);
    final home = driverHome(round: null);
    (home['buses'] as List).first
      ..['marker'] = 'assistant'
      ..['assistant'] = {'firstNameEn': 'Huda', 'lastNameEn': 'Saleh'};
    final fake = FakeBusSchool({
      '/driver/me': (_) => (200, home),
      '/driver/trips/t1/riders': (_) => (200, tripRiders(canMark: false)),
    });
    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          ...busOverrides(fake),
          driverTripProvider.overrideWith(
            () => _FixedTrip(
              DriverTripState(tripId: 't1', busId: 'bus-7', tripRound: 0, startedAt: now),
            ),
          ),
        ],
        child: MaterialApp(home: DriverShell(now: now)),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.text('Huda ticks the children'), findsOneWidget);
    expect(find.text('All 3 got on'), findsNothing);
    expect(find.text('End trip'), findsOneWidget);
    await tester.pumpWidget(const SizedBox());
  });

  testWidgets('the bus assistant waits for the driver, then ticks without Start or End', (
    tester,
  ) async {
    tester.view.physicalSize = const Size(1170, 2532);
    tester.view.devicePixelRatio = 3;
    addTearDown(tester.view.reset);
    final now = DateTime(2026, 12, 27, 7, 15);
    Map<String, dynamic> home({bool trip = false}) {
      final h = driverHome(
        round: null,
        trip: trip ? {'tripId': 't1', 'tripRound': 0, 'startedAt': '2026-12-27T04:40:00Z'} : null,
      );
      (h['buses'] as List).first
        ..['role'] = 'assistant'
        ..['marker'] = 'assistant'
        ..['driver'] = {'firstNameEn': 'Khaled', 'lastNameEn': 'Haddad'};
      return h;
    }

    var started = false;
    final fake = FakeBusSchool({
      '/driver/me': (_) => (200, home(trip: started)),
      '/driver/trips/t1/riders': (_) => (200, tripRiders()),
    });
    await tester.pumpWidget(
      ProviderScope(
        overrides: busOverrides(fake),
        child: MaterialApp(home: DriverShell(now: now)),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.text('Waiting for Khaled to start the trip'), findsOneWidget);
    expect(find.text('Start trip'), findsNothing);
    started = true;
    await tester.pump(const Duration(seconds: 21));
    await tester.pumpAndSettle();
    expect(find.text('All 3 got on'), findsOneWidget);
    expect(find.text('Start trip'), findsNothing);
    expect(find.text('End trip'), findsNothing);
    await tester.pumpWidget(const SizedBox());
  });

  testWidgets('taps made with no signal wait and go with the same refs', (tester) async {
    tester.view.physicalSize = const Size(1170, 2532);
    tester.view.devicePixelRatio = 3;
    addTearDown(tester.view.reset);
    final now = DateTime(2026, 12, 27, 7, 15);
    var online = false;
    final fake = FakeBusSchool({
      '/driver/me': (_) => (200, driverHome(round: null)),
      '/driver/trips/t1/riders': (_) => (200, tripRiders()),
      '/driver/trips/t1/marks': (_) =>
          online ? (201, {'riders': tripRiders()['riders'], 'saved': 3}) : (503, null),
    });
    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          ...busOverrides(fake),
          driverTripProvider.overrideWith(
            () => _FixedTrip(
              DriverTripState(tripId: 't1', busId: 'bus-7', tripRound: 0, startedAt: now),
            ),
          ),
        ],
        child: MaterialApp(home: DriverShell(now: now)),
      ),
    );
    await tester.pumpAndSettle();
    await tester.ensureVisible(find.text('All 3 got on'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('All 3 got on'));
    await tester.pumpAndSettle();
    await tester.dragUntilVisible(
      find.text('3 taps wait for signal'),
      find.byType(CustomScrollView).first,
      const Offset(0, -200),
    );
    expect(find.text('3 taps wait for signal'), findsOneWidget);
    online = true;
    await tester.pump(const Duration(seconds: 21));
    await tester.pumpAndSettle();
    final sends = fake.requests.where((r) => r.path == '/driver/trips/t1/marks').toList();
    expect(sends.length, 2);
    List<Object?> refs(int i) => [
      for (final m in (sends[i].data as Map)['marks'] as List) m['clientRef'],
    ];
    expect(refs(1), refs(0));
    expect(find.text('3 taps wait for signal'), findsNothing);
    await tester.pumpWidget(const SizedBox());
  });
}
