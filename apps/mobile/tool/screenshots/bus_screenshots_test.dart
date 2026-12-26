// Design screenshots of the live-bus screens (driver, parent), in English and Arabic, light and
// dark, at a 390 x 844 phone size. Not part of `flutter test`: run it on its own with real fonts:
//
//   FONT_DIR=<folder with Roboto-*.ttf, NotoSansArabic_*.ttf, MaterialIcons-Regular.otf> \
//   OUT_DIR=<folder for the PNGs> flutter test tool/screenshots/bus_screenshots_test.dart
//
// The map is the drawn stand-in (SampleBusMap): streets and park are illustrations.
import 'dart:io';
import 'dart:ui' as ui;

import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter/services.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:intl/date_symbol_data_local.dart';
import 'package:munaxa_mobile/core/config/flavor.dart';
import 'package:munaxa_mobile/core/theme/app_theme.dart';
import 'package:munaxa_mobile/data/bus/bus_api.dart';
import 'package:munaxa_mobile/features/driver/driver_shell.dart';
import 'package:munaxa_mobile/features/driver/driver_trip_controller.dart';
import 'package:munaxa_mobile/features/parent_portal/parent_shell.dart';

import '../../test/support/bus_fakes.dart';

final _fontDir = Platform.environment['FONT_DIR'];
final _outDir = Platform.environment['OUT_DIR'];

Future<void> _loadFonts() async {
  final dir = Directory(_fontDir!);
  Future<void> family(String name, bool Function(String) match) async {
    final loader = FontLoader(name);
    for (final f in dir.listSync().whereType<File>().where((f) => match(f.uri.pathSegments.last))) {
      loader.addFont(f.readAsBytes().then((b) => ByteData.view(b.buffer)));
    }
    await loader.load();
  }

  await family('Roboto', (n) => n.startsWith('Roboto-') && !n.contains('Italic'));
  await family('NotoSansArabic', (n) => n.startsWith('NotoSansArabic'));
  await family('MaterialIcons', (n) => n == 'MaterialIcons-Regular.otf');
}

ThemeData _withFonts(ThemeData t) => t.copyWith(
  textTheme: t.textTheme.apply(fontFamily: 'Roboto', fontFamilyFallback: const ['NotoSansArabic']),
  primaryTextTheme: t.primaryTextTheme.apply(
    fontFamily: 'Roboto',
    fontFamilyFallback: const ['NotoSansArabic'],
  ),
);

class _FixedTrip extends DriverTripController {
  _FixedTrip(this.fixed);
  final DriverTripState fixed;
  @override
  DriverTripState build() => fixed;
}

final _key = GlobalKey();

Future<void> _shoot(
  WidgetTester tester,
  String name, {
  required Widget home,
  required List<Override> overrides,
  required String lang,
  required bool dark,
  Future<void> Function()? before,
}) async {
  tester.view.physicalSize = const Size(1170, 2532);
  tester.view.devicePixelRatio = 3;
  await tester.pumpWidget(
    ProviderScope(
      overrides: overrides,
      child: RepaintBoundary(
        key: _key,
        child: MaterialApp(
          debugShowCheckedModeBanner: false,
          theme: _withFonts(AppTheme.light),
          darkTheme: _withFonts(AppTheme.dark),
          themeMode: dark ? ThemeMode.dark : ThemeMode.light,
          locale: Locale(lang),
          supportedLocales: const [Locale('en'), Locale('ar')],
          localizationsDelegates: GlobalMaterialLocalizations.delegates,
          home: home,
        ),
      ),
    ),
  );
  for (var i = 0; i < 6; i++) {
    await tester.pump(const Duration(milliseconds: 100));
  }
  if (before != null) await before();
  for (var i = 0; i < 6; i++) {
    await tester.pump(const Duration(milliseconds: 100));
  }
  final boundary = tester.renderObject<RenderRepaintBoundary>(find.byKey(_key));
  final bytes = await tester.runAsync(() async {
    final image = await boundary.toImage(pixelRatio: 2);
    final data = await image.toByteData(format: ui.ImageByteFormat.png);
    return data!.buffer.asUint8List();
  });
  File('$_outDir/$name.png').writeAsBytesSync(bytes!);
  await tester.pumpWidget(const SizedBox());
}

void main() {
  final skip = _fontDir == null || _outDir == null;

  setUpAll(() async {
    if (skip) return;
    await initializeDateFormatting('en');
    await initializeDateFormatting('ar');
    await _loadFonts();
    Directory(_outDir!).createSync(recursive: true);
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

  // A fixed clock: 7:05 on a school morning, and 1:40 in the afternoon.
  final morning = DateTime(2026, 12, 27, 7, 5);
  final afternoon = DateTime(2026, 12, 27, 13, 40);
  final sharing = DriverTripState(
    tripId: 't1',
    busId: 'bus-7',
    tripRound: 0,
    startedAt: morning.subtract(const Duration(minutes: 23)),
    lastSentAt: morning.subtract(const Duration(seconds: 4)),
    lastFixAt: morning,
    lastFix: TripPoint(lat: 31.978, lng: 35.851, at: morning, heading: 120),
    pending: 0,
  );
  final offline = DriverTripState(
    tripId: 't1',
    busId: 'bus-7',
    tripRound: 0,
    startedAt: morning.subtract(const Duration(minutes: 31)),
    lastSentAt: morning.subtract(const Duration(minutes: 2)),
    lastFixAt: morning,
    lastFix: TripPoint(lat: 31.968, lng: 35.86, at: morning),
    pending: 12,
  );

  FakeBusSchool driverFake({bool round = false}) =>
      FakeBusSchool({'/driver/me': (_) => (200, driverHome(round: round ? null : 1))});

  FakeBusSchool parentFake(Map<String, dynamic> view) => FakeBusSchool({
    '/parent/children': (_) => (
      200,
      [
        {
          'studentId': 'kid-1',
          'relation': 'MOTHER',
          'isPrimary': true,
          'firstNameEn': 'Lina',
          'lastNameEn': 'Haddad',
          'firstNameAr': 'لينا',
          'lastNameAr': 'حداد',
          'sectionId': null,
          'status': 'ACTIVE',
        },
      ],
    ),
    '/parent/bus': (_) => (200, view),
  });

  for (final lang in ['en', 'ar']) {
    for (final dark in [false, true]) {
      final mode = dark ? 'dark' : 'light';

      testWidgets('driver morning $lang $mode', skip: skip, (tester) async {
        await _shoot(
          tester,
          '1-driver-morning-$lang-$mode',
          home: DriverShell(now: morning),
          overrides: busOverrides(driverFake(round: true), lang: lang),
          lang: lang,
          dark: dark,
        );
      });

      testWidgets('driver afternoon $lang $mode', skip: skip, (tester) async {
        await _shoot(
          tester,
          '2-driver-afternoon-$lang-$mode',
          home: DriverShell(now: afternoon),
          overrides: busOverrides(driverFake(round: true), lang: lang),
          lang: lang,
          dark: dark,
        );
      });

      testWidgets('driver sharing $lang $mode', skip: skip, (tester) async {
        await _shoot(
          tester,
          '3-driver-sharing-$lang-$mode',
          home: DriverShell(now: morning),
          overrides: [
            ...busOverrides(driverFake(round: true), lang: lang),
            driverTripProvider.overrideWith(() => _FixedTrip(sharing)),
          ],
          lang: lang,
          dark: dark,
        );
      });

      testWidgets('driver no signal $lang $mode', skip: skip, (tester) async {
        await _shoot(
          tester,
          '4-driver-no-signal-$lang-$mode',
          home: DriverShell(now: morning),
          overrides: [
            ...busOverrides(driverFake(round: true), lang: lang),
            driverTripProvider.overrideWith(() => _FixedTrip(offline)),
          ],
          lang: lang,
          dark: dark,
        );
      });

      testWidgets('driver route $lang $mode', skip: skip, (tester) async {
        await _shoot(
          tester,
          '5-driver-route-$lang-$mode',
          home: DriverShell(now: afternoon),
          overrides: busOverrides(driverFake(round: true), lang: lang),
          lang: lang,
          dark: dark,
          before: () => tester.tap(find.byIcon(Icons.route_outlined)),
        );
      });

      testWidgets('driver you $lang $mode', skip: skip, (tester) async {
        await _shoot(
          tester,
          '6-driver-you-$lang-$mode',
          home: DriverShell(now: morning),
          overrides: [
            ...busOverrides(driverFake(round: true), lang: lang),
            driverTripProvider.overrideWith(() => _FixedTrip(sharing)),
          ],
          lang: lang,
          dark: dark,
          before: () => tester.tap(find.byIcon(Icons.account_circle_outlined)),
        );
      });

      Future<void> openBusTab(WidgetTester tester) async {
        await tester.tap(find.byIcon(Icons.directions_bus_outlined).first);
      }

      testWidgets('parent live $lang $mode', skip: skip, (tester) async {
        await _shoot(
          tester,
          '4-parent-on-the-way-$lang-$mode',
          home: const ParentShell(),
          overrides: busOverrides(parentFake(familyView()), lang: lang),
          lang: lang,
          dark: dark,
          before: () => openBusTab(tester),
        );
      });

      testWidgets('parent waiting $lang $mode', skip: skip, (tester) async {
        await _shoot(
          tester,
          '5-parent-waiting-for-signal-$lang-$mode',
          home: const ParentShell(),
          overrides: busOverrides(
            parentFake(
              familyView(fresh: false, at: DateTime.now().subtract(const Duration(minutes: 3))),
            ),
            lang: lang,
          ),
          lang: lang,
          dark: dark,
          before: () => openBusTab(tester),
        );
      });

      testWidgets('parent no trip $lang $mode', skip: skip, (tester) async {
        await _shoot(
          tester,
          '6-parent-not-on-a-trip-$lang-$mode',
          home: const ParentShell(),
          overrides: busOverrides(parentFake(familyView(trip: false)), lang: lang),
          lang: lang,
          dark: dark,
          before: () => openBusTab(tester),
        );
      });
    }
  }
}
