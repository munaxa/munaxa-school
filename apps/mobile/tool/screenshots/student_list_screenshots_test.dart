// Design screenshots of the bus student list (driver, bus assistant, parent Not riding), at a
// 390 x 844 phone size. Not part of `flutter test`: run it on its own with real fonts:
//
//   FONT_DIR=<folder with Roboto-*.ttf, NotoSansArabic_*.ttf, MaterialIcons-Regular.otf> \
//   OUT_DIR=<folder for the PNGs> flutter test tool/screenshots/student_list_screenshots_test.dart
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
  double height = 844,
}) async {
  tester.view.physicalSize = Size(1170, height * 3);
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

  final morning = DateTime(2026, 12, 27, 7, 18);
  final afternoon = DateTime(2026, 12, 27, 13, 28);
  DriverTripState onTrip(int round, DateTime now) => DriverTripState(
    tripId: 't1',
    busId: 'bus-7',
    tripRound: round,
    startedAt: now.subtract(const Duration(minutes: 38)),
    lastSentAt: now.subtract(const Duration(seconds: 4)),
    lastFixAt: now,
    lastFix: TripPoint(lat: 31.97, lng: 35.86, at: now, heading: 120),
  );

  Map<String, dynamic> home({
    String role = 'driver',
    String marker = 'driver',
    Map<String, dynamic>? trip,
  }) {
    final h = driverHome(round: null, trip: trip);
    (h['buses'] as List).first
      ..['role'] = role
      ..['marker'] = marker
      ..['driver'] = {'firstNameEn': 'Khaled', 'firstNameAr': 'خالد', 'lastNameEn': 'Haddad'}
      ..['assistant'] = marker == 'assistant'
          ? {'firstNameEn': 'Huda', 'firstNameAr': 'هدى', 'lastNameEn': 'Saleh'}
          : null;
    return h;
  }

  Map<String, dynamic> allOn(Map<String, dynamic> riders) => {
    ...riders,
    'riders': [
      for (final r in riders['riders'] as List)
        (r as Map<String, dynamic>)['status'] == 'waiting' && r['notRiding'] != true
            ? {...r, 'status': 'on'}
            : r,
    ],
  };

  List<Override> driver(
    String lang,
    Map<String, dynamic> h,
    Map<String, dynamic> riders, [
    DriverTripState? trip,
  ]) => [
    ...busOverrides(
      FakeBusSchool({
        '/driver/me': (_) => (200, h),
        '/driver/trips/t1/riders': (_) => (200, riders),
      }),
      lang: lang,
    ),
    if (trip != null) driverTripProvider.overrideWith(() => _FixedTrip(trip)),
  ];

  String ymd(int days) {
    final d = DateTime.now().add(Duration(days: days));
    return '${d.year}-${d.month.toString().padLeft(2, '0')}-${d.day.toString().padLeft(2, '0')}';
  }

  final today = DateTime.now();
  DateTime at(int h, int m) => DateTime(today.year, today.month, today.day, h, m);
  final parentView = {
    ...familyView(trip: false),
    'today': [
      {'event': 'BOARD_AM', 'at': at(7, 4).toUtc().toIso8601String(), 'stop': 'Gate 3, Khalda'},
      {'event': 'ARRIVE_SCHOOL', 'at': at(7, 34).toUtc().toIso8601String(), 'stop': null},
    ],
  };
  List<Override> parent(String lang) => busOverrides(
    FakeBusSchool({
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
      '/parent/bus': (_) => (200, parentView),
      '/parent/bus/skips': (_) => (
        200,
        [
          {'id': 'k1', 'date': ymd(1), 'morning': true, 'afternoon': false, 'remind': true},
          {'id': 'k2', 'date': ymd(5), 'morning': true, 'afternoon': true, 'remind': true},
        ],
      ),
    }),
    lang: lang,
  );

  Future<void> openBusTab(WidgetTester tester) async {
    await tester.tap(find.byIcon(Icons.directions_bus_outlined).first);
  }

  for (final (lang, dark) in [('en', false), ('ar', true)]) {
    final tag = '$lang-${dark ? 'dark' : 'light'}';

    testWidgets('next stop $tag', skip: skip, (tester) async {
      await _shoot(
        tester,
        '1-next-stop-$tag',
        home: DriverShell(now: morning),
        overrides: driver(lang, home(), tripRiders(), onTrip(0, morning)),
        lang: lang,
        dark: dark,
      );
    });

    testWidgets('one child missing $tag', skip: skip, (tester) async {
      await _shoot(
        tester,
        '2-one-child-missing-$tag',
        home: DriverShell(now: morning),
        overrides: driver(lang, home(), tripRiders(), onTrip(0, morning)),
        lang: lang,
        dark: dark,
        before: () async {
          await tester.tap(find.text(lang == 'ar' ? 'عمر خليل' : 'Omar Khalil').first);
        },
      );
    });

    testWidgets('morning at school $tag', skip: skip, (tester) async {
      await _shoot(
        tester,
        '3-morning-at-school-$tag',
        home: DriverShell(now: morning),
        overrides: driver(lang, home(), allOn(tripRiders()), onTrip(0, morning)),
        lang: lang,
        dark: dark,
      );
    });

    testWidgets('afternoon at school $tag', skip: skip, (tester) async {
      await _shoot(
        tester,
        '4-afternoon-at-school-$tag',
        home: DriverShell(now: afternoon),
        overrides: driver(lang, home(), tripRiders(round: 1), onTrip(1, afternoon)),
        lang: lang,
        dark: dark,
        height: 1180,
      );
    });

    testWidgets('afternoon drop-off $tag', skip: skip, (tester) async {
      await _shoot(
        tester,
        '5-afternoon-drop-off-$tag',
        home: DriverShell(now: afternoon),
        overrides: driver(lang, home(), allOn(tripRiders(round: 1)), onTrip(1, afternoon)),
        lang: lang,
        dark: dark,
      );
    });

    testWidgets('assistant phone $tag', skip: skip, (tester) async {
      await _shoot(
        tester,
        '6-assistant-phone-$tag',
        home: DriverShell(now: morning),
        overrides: driver(
          lang,
          home(
            role: 'assistant',
            marker: 'assistant',
            trip: {'tripId': 't1', 'tripRound': 0, 'startedAt': '2026-12-27T03:40:00Z'},
          ),
          tripRiders(),
        ),
        lang: lang,
        dark: dark,
      );
    });

    testWidgets('assistant waiting $tag', skip: skip, (tester) async {
      await _shoot(
        tester,
        '7-assistant-waiting-for-driver-$tag',
        home: DriverShell(now: morning),
        overrides: driver(lang, home(role: 'assistant', marker: 'assistant'), tripRiders()),
        lang: lang,
        dark: dark,
      );
    });

    testWidgets('driver with assistant $tag', skip: skip, (tester) async {
      await _shoot(
        tester,
        '8-driver-with-assistant-$tag',
        home: DriverShell(now: morning),
        overrides: driver(
          lang,
          home(marker: 'assistant'),
          tripRiders(canMark: false),
          onTrip(0, morning),
        ),
        lang: lang,
        dark: dark,
      );
    });

    testWidgets('parent bus tab $tag', skip: skip, (tester) async {
      await _shoot(
        tester,
        '9-parent-today-and-not-riding-$tag',
        home: const ParentShell(),
        overrides: parent(lang),
        lang: lang,
        dark: dark,
        height: 1500,
        before: () => openBusTab(tester),
      );
    });

    testWidgets('parent not riding sheet $tag', skip: skip, (tester) async {
      await _shoot(
        tester,
        '10-parent-not-riding-sheet-$tag',
        home: const ParentShell(),
        overrides: parent(lang),
        lang: lang,
        dark: dark,
        before: () async {
          await openBusTab(tester);
          for (var i = 0; i < 6; i++) {
            await tester.pump(const Duration(milliseconds: 100));
          }
          final add = find.text(lang == 'ar' ? 'لن يركب في يوم ما' : 'Not riding on a day');
          await tester.ensureVisible(add);
          await tester.pump(const Duration(milliseconds: 300));
          await tester.tap(add);
          for (var i = 0; i < 6; i++) {
            await tester.pump(const Duration(milliseconds: 100));
          }
        },
      );
    });
  }
}
