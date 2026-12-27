// Screenshots of home locations and in-app directions (owner, 27 Dec 2026): the Parent app's
// home section and map picker with the 2 km area, and the Driver app with homes as stops and the
// road path drawn in the app. 390 x 844 phone size. Not part of `flutter test`:
//
//   FONT_DIR=<folder with Roboto-*.ttf, NotoSansArabic_*.ttf, MaterialIcons-Regular.otf> \
//   OUT_DIR=<folder for the PNGs> flutter test tool/screenshots/home_location_screenshots_test.dart
//
// The map is the drawn stand-in (SampleBusMap): streets and park are illustrations.
import 'dart:convert';
import 'dart:io';
import 'dart:math' as math;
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
import 'package:munaxa_mobile/features/bus/bus_map.dart';
import 'package:munaxa_mobile/features/bus/place_search.dart';
import 'package:munaxa_mobile/features/driver/driver_shell.dart';
import 'package:munaxa_mobile/features/driver/driver_trip_controller.dart';
import 'package:munaxa_mobile/features/parent_portal/parent_home_location.dart';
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
  // Real soft shadows, as on a phone (flutter_test draws them as solid blocks by default).
  debugDisableShadows = false;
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
  debugDisableShadows = true;
}

/// The picker's map stand-in: the sample streets, and the 2 km area around the school's point.
class _SamplePickerMap extends StatelessWidget {
  const _SamplePickerMap({required this.at, required this.anchor, required this.maxMetres});
  final MapPoint at;
  final MapPoint? anchor;
  final double maxMetres;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    return Stack(
      fit: StackFit.expand,
      children: [
        const SampleBusMap(data: BusMapData(bus: null, stops: [], bottomInset: 0)),
        if (anchor != null)
          CustomPaint(
            painter: _RingPainter(
              colour: scheme.primary,
              fraction: 0.46,
              offset: const Offset(-26, 18),
            ),
          ),
      ],
    );
  }
}

class _RingPainter extends CustomPainter {
  _RingPainter({required this.colour, required this.fraction, required this.offset});
  final Color colour;
  final double fraction;
  final Offset offset;
  @override
  void paint(Canvas canvas, Size size) {
    final c = size.center(offset);
    final r = math.min(size.width, size.height) * fraction;
    canvas.drawCircle(c, r, Paint()..color = colour.withValues(alpha: 0.10));
    canvas.drawCircle(
      c,
      r,
      Paint()
        ..color = colour.withValues(alpha: 0.7)
        ..style = PaintingStyle.stroke
        ..strokeWidth = 2,
    );
  }

  @override
  bool shouldRepaint(covariant CustomPainter oldDelegate) => false;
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

  void driverFlavor() => AppConfig.init(
    const AppConfig(
      flavor: Flavor.driver,
      appName: 'Munaxa Driver',
      apiBaseUrl: 'http://school.test/api/v1',
    ),
  );
  void parentFlavor() => AppConfig.init(
    const AppConfig(
      flavor: Flavor.parent,
      appName: 'Munaxa Parent',
      apiBaseUrl: 'http://school.test/api/v1',
    ),
  );

  // --- Driver: the morning trip with two children picked up at home ---------------------------
  final morning = DateTime(2026, 12, 28, 7, 9);
  const bus = (31.9705, 35.8585);
  const gate = (31.985, 35.84);
  const linaHome = (31.9668, 35.8652);
  const mecca = (31.9622, 35.8712);
  const saraHome = (31.9571, 35.8768);
  Map<String, dynamic> stop(
    String id,
    String name,
    int seq,
    (double, double) p,
    String? time, {
    String? en,
    String? ar,
  }) => {
    'id': id,
    'name': name,
    'sequence': seq,
    'lat': p.$1,
    'lng': p.$2,
    'pickupTime': time,
    'home': en != null,
    if (en != null) 'student': {'firstNameEn': en, 'firstNameAr': ar},
  };
  final routeStops = [
    stop('stop-1', 'Gate 3, Khalda', 1, gate, '07:05'),
    stop('home:s5', '', 2, linaHome, null, en: 'Lina', ar: 'لينا'),
    stop('stop-2', 'Mecca Street', 3, mecca, '07:16'),
    stop('home:s7', '', 4, saraHome, null, en: 'Sara', ar: 'سارة'),
  ];
  Map<String, dynamic> rider(
    String id,
    String f,
    String l,
    String fa,
    String la,
    Map<String, dynamic> st,
    String status,
  ) => {
    'studentId': id,
    'firstNameEn': f,
    'lastNameEn': l,
    'firstNameAr': fa,
    'lastNameAr': la,
    'gradeEn': 'Grade 4',
    'gradeAr': 'الصف الرابع',
    'stop': {...st}..remove('student'),
    'status': status,
    'markedAt': null,
    'notRiding': false,
    'absentToday': false,
  };
  final riders = {
    'trip': {'id': 't1', 'tripRound': 0, 'busId': 'bus-7', 'startedAt': '2026-12-28T04:00:00Z'},
    'canMark': true,
    'riders': [
      rider('s1', 'Yazan', 'Odeh', 'يزن', 'عودة', routeStops[0], 'on'),
      rider('s2', 'Maya', 'Saleh', 'مايا', 'صالح', routeStops[0], 'on'),
      rider('s5', 'Lina', 'Haddad', 'لينا', 'حداد', routeStops[1], 'waiting'),
      rider('s4', 'Noor', 'Hamdan', 'نور', 'حمدان', routeStops[2], 'waiting'),
      rider('s6', 'Omar', 'Khalil', 'عمر', 'خليل', routeStops[2], 'waiting'),
      rider('s7', 'Sara', 'Nasser', 'سارة', 'ناصر', routeStops[3], 'waiting'),
    ],
  };
  // A road-like path (right-angle turns) between two points.
  List<List<double>> road((double, double) a, (double, double) b) {
    final mid = (a.$1, (a.$2 + b.$2) / 2);
    final mid2 = (b.$1, (a.$2 + b.$2) / 2);
    return [
      for (final p in [a, mid, mid2, b]) [p.$2, p.$1],
    ];
  }

  Map<String, dynamic> leg(String to, (double, double) a, (double, double) b, int m, int s) => {
    'to': to,
    'distanceMetres': m,
    'durationSeconds': s,
    'path': road(a, b),
  };
  final route = {
    'route': {
      'distanceMetres': 3100,
      'durationSeconds': 520,
      'legs': [
        leg('home:s5', bus, linaHome, 900, 170),
        leg('stop-2', linaHome, mecca, 1000, 160),
        leg('home:s7', mecca, saraHome, 1200, 190),
      ],
    },
  };
  Map<String, dynamic> driverMe() {
    final h = driverHome(round: null, trip: null);
    (h['buses'] as List).first
      ..['role'] = 'driver'
      ..['marker'] = 'driver'
      ..['driver'] = {'firstNameEn': 'Khaled', 'firstNameAr': 'خالد', 'lastNameEn': 'Haddad'}
      ..['assistant'] = null
      ..['route'] = {
        ...((h['buses'] as List).first as Map<String, dynamic>)['route'] as Map<String, dynamic>,
        'stops': routeStops,
      };
    return h;
  }

  final onTrip = DriverTripState(
    tripId: 't1',
    busId: 'bus-7',
    tripRound: 0,
    startedAt: morning.subtract(const Duration(minutes: 24)),
    lastSentAt: morning.subtract(const Duration(seconds: 4)),
    lastFixAt: morning,
    lastFix: TripPoint(lat: bus.$1, lng: bus.$2, at: morning, heading: 140),
  );
  List<Override> driver(String lang) => [
    ...busOverrides(
      FakeBusSchool({
        '/driver/me': (_) => (200, driverMe()),
        '/driver/trips/t1/riders': (_) => (200, riders),
        '/driver/trips/t1/route': (_) => (200, route),
      }),
      lang: lang,
    ),
    driverTripProvider.overrideWith(() => _FixedTrip(onTrip)),
  ];

  // --- Parent: the Bus tab's home section and the map picker -----------------------------------
  final parentView = {
    ...familyView(trip: false),
    'stop': {'name': '', 'lat': linaHome.$1, 'lng': linaHome.$2, 'pickupTime': null, 'home': true},
  };
  Map<String, dynamic> homeJson({bool byParent = false}) => {
    'lat': linaHome.$1,
    'lng': linaHome.$2,
    'anchor': {'lat': linaHome.$1, 'lng': linaHome.$2},
    'confirmed': true,
    'source': byParent ? 'PARENT' : 'OFFICE',
    'parentChangedAt': null,
    'updatedAt': '2026-12-27T09:00:00Z',
    'maxMoveMetres': 2000,
  };
  List<Override> parent(String lang, {Map<String, dynamic>? home}) => [
    ...busOverrides(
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
        '/parent/bus/skips': (_) => (200, <Object>[]),
        '/parent/home-location': (_) => (200, {'home': home ?? homeJson()}),
      }),
      lang: lang,
    ),
    // The real place list when PLACES_JSON names a copy of it, otherwise a few sample places.
    placeIndexProvider.overrideWith((ref) async {
      final file = Platform.environment['PLACES_JSON'];
      if (file != null) return PlaceIndex.fromJson(jsonDecode(File(file).readAsStringSync()));
      return PlaceIndex.fromJson({
        'format': 1,
        'rows': [
          ['c', 'عمّان', 'Amman', 35.93, 31.95, -1],
          ['a', 'الصويفية', 'Sweifieh', 35.866, 31.958, 0],
          ['s', 'شارع الصويفية', 'Sweifieh Street', 35.864, 31.957, 1],
          ['l', 'مسجد الصويفية', 'Sweifieh Mosque', 35.867, 31.959, 1],
        ],
      });
    }),
    homePickerMapBuilderProvider.overrideWithValue(
      (context, start, anchor, maxMetres, onMoved, jump) =>
          _SamplePickerMap(at: start, anchor: anchor, maxMetres: maxMetres),
    ),
  ];

  for (final (lang, dark) in [('en', false), ('ar', true)]) {
    final tag = '$lang-${dark ? 'dark' : 'light'}';

    testWidgets('driver next stop is a home $tag', skip: skip, (tester) async {
      driverFlavor();
      await _shoot(
        tester,
        '1-driver-next-stop-home-$tag',
        home: DriverShell(now: morning),
        overrides: driver(lang),
        lang: lang,
        dark: dark,
      );
    });

    testWidgets('driver road path $tag', skip: skip, (tester) async {
      driverFlavor();
      await _shoot(
        tester,
        '2-driver-road-path-$tag',
        home: DriverShell(now: morning),
        overrides: driver(lang),
        lang: lang,
        dark: dark,
        height: 1520,
      );
    });

    testWidgets('parent home section $tag', skip: skip, (tester) async {
      parentFlavor();
      await _shoot(
        tester,
        '3-parent-bus-tab-home-$tag',
        home: const ParentShell(),
        overrides: parent(lang),
        lang: lang,
        dark: dark,
        height: 1300,
        before: () => tester.tap(find.byIcon(Icons.directions_bus_outlined).first),
      );
    });

    testWidgets('parent picker within 2 km $tag', skip: skip, (tester) async {
      parentFlavor();
      await _shoot(
        tester,
        '4-parent-move-home-within-2km-$tag',
        home: HomePickerScreen(studentId: 'kid-1', home: HomeLocation.fromJson(homeJson())),
        overrides: parent(lang),
        lang: lang,
        dark: dark,
      );
    });

    testWidgets('parent picker search $tag', skip: skip, (tester) async {
      parentFlavor();
      await _shoot(
        tester,
        '6-parent-search-the-map-$tag',
        home: HomePickerScreen(studentId: 'kid-1', home: HomeLocation.fromJson(homeJson())),
        overrides: parent(lang),
        lang: lang,
        dark: dark,
        before: () async {
          await tester.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 1500)));
          await tester.pump();
          await tester.tap(find.byType(TextField).first);
          await tester.enterText(find.byType(TextField).first, lang == 'ar' ? 'صويف' : 'sweif');
        },
      );
    });

    testWidgets('parent picker first point $tag', skip: skip, (tester) async {
      parentFlavor();
      await _shoot(
        tester,
        '5-parent-first-home-waits-for-office-$tag',
        home: const HomePickerScreen(studentId: 'kid-1'),
        overrides: parent(lang),
        lang: lang,
        dark: dark,
      );
    });
  }
}
