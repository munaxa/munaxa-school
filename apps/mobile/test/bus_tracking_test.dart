import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:intl/date_symbol_data_local.dart';
import 'package:munaxa_mobile/core/security/app_lock.dart';
import 'package:munaxa_mobile/data/auth/token_storage.dart';
import 'package:munaxa_mobile/features/auth/auth_controller.dart';
import 'package:munaxa_mobile/features/auth/auth_providers.dart';
import 'package:munaxa_mobile/core/config/flavor.dart';
import 'package:munaxa_mobile/data/bus/bus_api.dart';
import 'package:munaxa_mobile/features/bus/bus_map.dart';
import 'package:munaxa_mobile/features/bus/family_bus_tab.dart';
import 'package:munaxa_mobile/features/driver/driver_shell.dart';
import 'package:munaxa_mobile/features/driver/driver_trip_controller.dart';
import 'package:munaxa_mobile/features/driver/location_source.dart';

import 'support/bus_fakes.dart';

TripPoint _p(int secondsAgo, [double lat = 31.97]) => TripPoint(
  lat: lat,
  lng: 35.86,
  at: DateTime.now().subtract(Duration(seconds: secondsAgo)),
  accuracy: 8,
);

Future<void> _settle() => Future<void>.delayed(const Duration(milliseconds: 30));

void main() {
  setUpAll(() async {
    await initializeDateFormatting('en');
    await initializeDateFormatting('ar');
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

  group('driver trip', () {
    late FakeBusSchool fake;
    late FakeLocation location;
    late ProviderContainer container;
    var pointsStatus = 200;

    setUp(() {
      pointsStatus = 200;
      fake = FakeBusSchool({
        '/driver/trips': (_) =>
            (201, {'id': 't1', 'startedAt': DateTime.now().toUtc().toIso8601String()}),
        '/driver/trips/t1/points': (_) => (pointsStatus, {'accepted': 1}),
        '/driver/trips/t1/end': (_) => (200, {'id': 't1'}),
      });
      location = FakeLocation();
      container = ProviderContainer(overrides: busOverrides(fake, location: location));
    });

    tearDown(() => container.dispose());

    test('does not start without location permission', () async {
      location.access = LocationAccess.denied;
      await container.read(driverTripProvider.notifier).start('bus-7');
      final state = container.read(driverTripProvider);
      expect(state.onTrip, isFalse);
      expect(state.notice, DriverNotice.permissionDenied);
      expect(fake.requests.where((r) => r.path == '/driver/trips'), isEmpty);
    });

    test('starts, sends positions, keeps them without signal, and ends', () async {
      final trip = container.read(driverTripProvider.notifier);
      await trip.start('bus-7', tripRound: 1);
      expect(container.read(driverTripProvider).tripId, 't1');
      expect(fake.requests.first.data, {'busId': 'bus-7', 'tripRound': 1});

      location.emit(_p(20));
      await _settle();
      await trip.flush();
      await _settle();
      expect(fake.requests.where((r) => r.path == '/driver/trips/t1/points'), hasLength(1));

      // No signal: positions wait and go together when it returns.
      pointsStatus = 503;
      location.emit(_p(10));
      location.emit(_p(0));
      await _settle();
      await trip.flush();
      expect(container.read(driverTripProvider).pending, 2);
      pointsStatus = 200;
      await trip.flush();
      expect(container.read(driverTripProvider).pending, 0);
      final last = fake.requests.lastWhere((r) => r.path == '/driver/trips/t1/points');
      expect((last.data as Map)['points'], hasLength(2));

      await trip.end();
      expect(fake.requests.last.path, '/driver/trips/t1/end');
      expect(container.read(driverTripProvider).onTrip, isFalse);
      expect(location.stopped, isTrue);
    });

    test('stops sharing at once when the server ended the trip', () async {
      final trip = container.read(driverTripProvider.notifier);
      await trip.start('bus-7');
      pointsStatus = 409;
      location.emit(_p(0));
      await _settle();
      await trip.flush();
      await _settle();
      final state = container.read(driverTripProvider);
      expect(state.onTrip, isFalse);
      expect(state.notice, DriverNotice.endedByServer);
      expect(location.stopped, isTrue);
    });

    test('stops sharing when bus tracking is no longer allowed', () async {
      final trip = container.read(driverTripProvider.notifier);
      await trip.start('bus-7');
      pointsStatus = 403;
      location.emit(_p(0));
      await _settle();
      await trip.flush();
      await _settle();
      final state = container.read(driverTripProvider);
      expect(state.onTrip, isFalse);
      expect(state.notice, DriverNotice.unavailable);
      expect(location.stopped, isTrue);
    });

    test('signing out ends the trip on the server and stops sharing', () async {
      final c = ProviderContainer(
        overrides: [
          ...busOverrides(fake, location: location),
          tokenStorageProvider.overrideWithValue(_NoTokens()),
          deviceLockProvider.overrideWithValue(_NoLock()),
          lockPreferenceProvider.overrideWithValue(_NoLockPreference()),
        ],
      );
      addTearDown(c.dispose);
      await c.read(driverTripProvider.notifier).start('bus-7');
      location.emit(_p(0));
      await _settle();
      await c.read(authControllerProvider.notifier).logout();
      await _settle();
      expect(fake.requests.where((r) => r.path == '/driver/trips/t1/end'), hasLength(1));
      expect(location.stopped, isTrue);
      expect(c.read(driverTripProvider).onTrip, isFalse);
    });

    test('a lost session stops sharing at once', () async {
      await container.read(driverTripProvider.notifier).start('bus-7');
      container.read(authControllerProvider.notifier).forceUnauthenticated();
      await _settle();
      expect(location.stopped, isTrue);
      expect(container.read(driverTripProvider).onTrip, isFalse);
    });

    test('drops a batch the server refuses as malformed, keeps sharing', () async {
      final trip = container.read(driverTripProvider.notifier);
      await trip.start('bus-7');
      pointsStatus = 400;
      location.emit(_p(0));
      await _settle();
      await trip.flush();
      await _settle();
      final state = container.read(driverTripProvider);
      expect(state.onTrip, isTrue);
      expect(state.pending, 0);
      await trip.end();
    });

    test('drops positions closer than 8 seconds apart', () async {
      final trip = container.read(driverTripProvider.notifier);
      await trip.start('bus-7');
      pointsStatus = 503;
      location.emit(_p(10));
      location.emit(_p(8));
      location.emit(_p(0));
      await _settle();
      expect(container.read(driverTripProvider).pending, 2);
      await trip.end();
    });
  });

  group('screens', () {
    Widget app(FakeBusSchool fake, Widget home, {String lang = 'en'}) => ProviderScope(
      overrides: busOverrides(fake, lang: lang, location: FakeLocation()),
      child: MaterialApp(home: Scaffold(body: home)),
    );

    testWidgets('a parent sees the bus on the way, its freshness and their stop', (tester) async {
      final fake = FakeBusSchool({'/parent/bus': (_) => (200, familyView())});
      await tester.pumpWidget(
        app(fake, FamilyBusTab(loaderKey: 'kid-1', loader: (api) => api.childBus('kid-1'))),
      );
      await tester.pumpAndSettle();
      expect(find.text('On the way'), findsOneWidget);
      expect(find.textContaining('Updated'), findsOneWidget);
      // The card starts small so the map stays clear: bus and distance only.
      expect(find.textContaining('from your stop'), findsOneWidget);
      expect(find.text('Gate 3, Khalda'), findsNothing);
      // Dots only (owner, 29 Dec 2026): no road line for families.
      final map = tester.widget<SampleBusMap>(find.byType(SampleBusMap));
      expect(map.data.path, isEmpty);
      expect(find.byTooltip('Show the bus and stop'), findsOneWidget);
      // A tap opens the details.
      await tester.tap(find.textContaining('from your stop'));
      await tester.pumpAndSettle();
      expect(find.text('Gate 3, Khalda'), findsOneWidget);
      expect(fake.requests.single.queryParameters, {'studentId': 'kid-1'});
      await tester.pumpWidget(const SizedBox());
    });

    testWidgets('no trip: no position, and a clear message', (tester) async {
      final fake = FakeBusSchool({'/parent/bus': (_) => (200, familyView(trip: false))});
      await tester.pumpWidget(
        app(fake, FamilyBusTab(loaderKey: 'k', loader: (a) => a.childBus('k'))),
      );
      await tester.pumpAndSettle();
      expect(find.text('Not on a trip now'), findsOneWidget);
      expect(find.textContaining('Updated'), findsNothing);
      await tester.pumpWidget(const SizedBox());
    });

    testWidgets('a stale position shows as waiting for signal', (tester) async {
      final fake = FakeBusSchool({
        '/parent/bus': (_) => (
          200,
          familyView(fresh: false, at: DateTime.now().subtract(const Duration(minutes: 4))),
        ),
      });
      await tester.pumpWidget(
        app(fake, FamilyBusTab(loaderKey: 'k', loader: (a) => a.childBus('k'))),
      );
      await tester.pumpAndSettle();
      expect(find.text('Waiting for signal'), findsOneWidget);
      expect(find.text('Updated 4 min ago'), findsOneWidget);
      await tester.pumpWidget(const SizedBox());
    });

    testWidgets('tracking off at the school, or not on a route', (tester) async {
      var fake = FakeBusSchool({'/me/bus': (_) => (403, null)});
      await tester.pumpWidget(app(fake, FamilyBusTab(loaderKey: 'me', loader: (a) => a.myBus())));
      await tester.pumpAndSettle();
      expect(find.text('Bus tracking is not turned on at your school.'), findsOneWidget);
      await tester.pumpWidget(const SizedBox());

      fake = FakeBusSchool({
        '/me/bus': (_) => (200, {'assigned': false}),
      });
      await tester.pumpWidget(app(fake, FamilyBusTab(loaderKey: 'me2', loader: (a) => a.myBus())));
      await tester.pumpAndSettle();
      expect(find.text('Not on a school bus route'), findsOneWidget);
      await tester.pumpWidget(const SizedBox());
    });

    testWidgets('the driver sees their bus and stops, and starts a trip', (tester) async {
      tester.view.physicalSize = const Size(1170, 2532);
      tester.view.devicePixelRatio = 3;
      addTearDown(tester.view.reset);
      final fake = FakeBusSchool({
        '/driver/me': (_) => (200, driverHome(round: null)),
        '/driver/trips': (_) =>
            (201, {'id': 't1', 'startedAt': DateTime.now().toUtc().toIso8601String()}),
      });
      await tester.pumpWidget(
        ProviderScope(
          overrides: busOverrides(fake, location: FakeLocation()),
          child: MaterialApp(home: DriverShell(now: DateTime(2026, 12, 27, 6, 30))),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.text('Good morning, Khaled'), findsOneWidget);
      expect(find.textContaining('Bus 7'), findsWidgets);
      expect(find.text('Mecca Street'), findsOneWidget);
      // Before noon the morning trip is picked, and the afternoon trips are there too.
      expect(find.text('Morning'), findsOneWidget);
      expect(find.text('1st trip'), findsOneWidget);
      expect(find.text('2nd trip'), findsOneWidget);
      expect(find.text('Pickups'), findsOneWidget);
      await tester.tap(find.text('Start trip'));
      for (var i = 0; i < 5; i++) {
        await tester.pump(const Duration(milliseconds: 100));
      }
      expect(fake.requests.firstWhere((r) => r.path == '/driver/trips').data, {
        'busId': 'bus-7',
        'tripRound': 0,
      });
      expect(find.text('On trip for'), findsOneWidget);
      expect(find.text('End trip'), findsOneWidget);
      // Sign out waits until the trip ends.
      await tester.tap(find.text('You'));
      await tester.pumpAndSettle();
      // Below the Security and Settings rows, so it may be out of view.
      expect(find.text('End the trip first', skipOffstage: false), findsOneWidget);
      await tester.pumpWidget(const SizedBox());
    });

    testWidgets('Arabic: right to left', (tester) async {
      final fake = FakeBusSchool({'/parent/bus': (_) => (200, familyView())});
      await tester.pumpWidget(
        ProviderScope(
          overrides: busOverrides(fake, lang: 'ar'),
          child: MaterialApp(
            locale: const Locale('ar'),
            supportedLocales: const [Locale('ar'), Locale('en')],
            localizationsDelegates: GlobalMaterialLocalizations.delegates,
            home: Scaffold(
              body: FamilyBusTab(loaderKey: 'k', loader: (a) => a.childBus('k')),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.text('في الطريق'), findsOneWidget);
      expect(Directionality.of(tester.element(find.text('في الطريق'))), TextDirection.rtl);
      await tester.pumpWidget(const SizedBox());
    });
  });
}

class _NoTokens implements TokenStorage {
  @override
  Future<String?> readAccess() async => null;
  @override
  Future<String?> readRefresh() async => null;
  @override
  Future<void> save({required String access, required String refresh}) async {}
  @override
  Future<void> clear() async {}
}

class _NoLock implements DeviceLock {
  @override
  Future<bool> available() async => false;
  @override
  Future<bool> unlock(String reason) async => false;
}

class _NoLockPreference implements LockPreference {
  @override
  Future<bool> read() async => false;
  @override
  Future<void> write(bool on) async {}
}
