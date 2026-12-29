// Design screenshots of the Parent app's Home (owner, 29 Dec 2026, look B with a fixed children
// switch), in English and Arabic, light and dark, at the top and scrolled down, at a 390 x 844
// phone size. Not part of `flutter test`: run it on its own with real fonts:
//
//   FONT_DIR=<folder with Roboto-*.ttf, NotoSansArabic_*.ttf, MaterialIcons-Regular.otf> \
//   OUT_DIR=<folder for the PNGs> flutter test tool/screenshots/parent_home_screenshots_test.dart
//
// Sample family: Lina and Omar, made-up names and figures.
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
import 'package:munaxa_mobile/data/academics/academics_api.dart';
import 'package:munaxa_mobile/data/academics/child_record_api.dart';
import 'package:munaxa_mobile/data/academics/class_news_api.dart';
import 'package:munaxa_mobile/data/bus/bus_api.dart';
import 'package:munaxa_mobile/data/parent_portal/parent_portal_api.dart';
import 'package:munaxa_mobile/features/academics/academics_providers.dart';
import 'package:munaxa_mobile/features/academics/child_record_providers.dart';
import 'package:munaxa_mobile/features/academics/class_news_providers.dart';
import 'package:munaxa_mobile/features/communication/notifications_providers.dart';
import 'package:munaxa_mobile/features/parent_portal/parent_bus_day.dart';
import 'package:munaxa_mobile/features/parent_portal/parent_home_screen.dart';
import 'package:munaxa_mobile/features/parent_portal/parent_portal_providers.dart';
import 'package:munaxa_mobile/features/parent_portal/parent_ui.dart';
import 'package:munaxa_mobile/features/settings/locale_controller.dart';
import 'package:munaxa_mobile/l10n/strings.dart';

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

final _key = GlobalKey();

ChildSummary _child(String id, String en, String ar) => ChildSummary.fromJson({
  'studentId': id,
  'relation': 'FATHER',
  'isPrimary': id == 'lina',
  'firstNameEn': en,
  'lastNameEn': 'Haddad',
  'firstNameAr': ar,
  'lastNameAr': 'حداد',
  'sectionId': 'sec-$id',
  'status': 'ACTIVE',
});

List<Override> _overrides(DateTime now) {
  final today = DateTime(now.year, now.month, now.day);
  DateTime at(int h, int m) => DateTime(now.year, now.month, now.day, h, m);
  return [
    childrenProvider.overrideWith(
      (ref) async => [_child('lina', 'Lina', 'لينا'), _child('omar', 'Omar', 'عمر')],
    ),
    childDashboardProvider.overrideWith(
      (ref) async => ChildDashboard.fromJson({
        'student': {'id': 'lina'},
        'attendanceLast30Days': {'PRESENT': 18, 'LATE': 1, 'ABSENT': 1},
        'upcomingHomework': 3,
        'outstandingBalance': '350.000',
        'pendingLeaveRequests': 1,
        'documentCount': 2,
        'unreadNotifications': 2,
      }),
    ),
    childAttendanceProvider.overrideWith(
      (ref) async => [AttendanceDay(date: today, status: 'PRESENT', classes: const {})],
    ),
    childBehaviorProvider.overrideWith((ref) async => const []),
    badgesProvider.overrideWith((ref) async => const []),
    unreadCountProvider.overrideWith((ref) async => 2),
    gradeReportProvider.overrideWith(
      (ref, id) async => GradeReport.fromJson({
        'overallPercent': 88,
        'subjects': [
          {'subject': 'Mathematics', 'averagePercent': 88, 'count': 2},
        ],
      }),
    ),
    childBusTodayProvider.overrideWith(
      (ref, id) async => [
        BusDayEvent(event: 'BOARD_AM', at: at(7, 12)),
        BusDayEvent(event: 'ARRIVE_SCHOOL', at: at(7, 41)),
      ],
    ),
    examSchedulesProvider.overrideWith(
      (ref) async => [
        ExamSchedule(
          id: 'e1',
          title: 'First semester exams',
          entries: [
            ExamEntry(
              date: today.add(const Duration(days: 5)),
              subject: 'Science',
              material: 'Pages 28 to 58',
            ),
            ExamEntry(date: today.add(const Duration(days: 7)), subject: 'Arabic', material: 'Units 1 to 3'),
          ],
        ),
      ],
    ),
    classDaysProvider.overrideWith(
      (ref) async => [
        ClassDay(
          id: 'd1',
          date: today,
          sectionName: 'B',
          gradeNameEn: 'Grade 6',
          gradeNameAr: 'الصف السادس',
          entries: const [
            ClassDayEntry(subject: 'Mathematics', text: 'Solved student book pages 91 and 92.'),
            ClassDayEntry(subject: 'Arabic', text: 'Studied the booklet, pages 24 to 26.'),
            ClassDayEntry(subject: 'English', text: 'Revised the grammar of units one to three.'),
          ],
        ),
      ],
    ),
  ];
}

Future<void> _shoot(
  WidgetTester tester,
  String name, {
  required String lang,
  required bool dark,
  double scroll = 0,
}) async {
  tester.view.physicalSize = const Size(1170, 2532);
  tester.view.devicePixelRatio = 3;
  tester.view.padding = const FakeViewPadding(top: 141, bottom: 102);
  final now = DateTime.now();
  await tester.pumpWidget(
    ProviderScope(
      overrides: [..._overrides(now), localeProvider.overrideWith(() => FixedLocale(lang))],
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
          home: Consumer(
            builder: (context, ref, _) {
              final s = ref.watch(stringsProvider);
              return Scaffold(
                extendBody: true,
                body: ParentDashboardTab(
                  onOpenBus: () {},
                  onOpenGrades: () {},
                  onOpenRequests: (_) {},
                  now: now,
                ),
                bottomNavigationBar: ParentGlassTabBar(
                  index: 0,
                  onSelect: (_) {},
                  items: [
                    (label: s.t('parent.tab.home'), icon: Icons.home_outlined, selected: Icons.home_rounded),
                    (
                      label: s.t('bus.tab'),
                      icon: Icons.directions_bus_outlined,
                      selected: Icons.directions_bus_rounded,
                    ),
                    (
                      label: s.t('parent.tab.grades'),
                      icon: Icons.star_outline_rounded,
                      selected: Icons.star_rounded,
                    ),
                    (
                      label: s.t('parent.tab.requests'),
                      icon: Icons.description_outlined,
                      selected: Icons.description_rounded,
                    ),
                    (
                      label: s.t('parent.tab.you'),
                      icon: Icons.account_circle_outlined,
                      selected: Icons.account_circle,
                    ),
                  ],
                ),
              );
            },
          ),
        ),
      ),
    ),
  );
  for (var i = 0; i < 8; i++) {
    await tester.pump(const Duration(milliseconds: 100));
  }
  if (scroll > 0) {
    await tester.drag(find.byType(CustomScrollView), Offset(0, -scroll));
    for (var i = 0; i < 8; i++) {
      await tester.pump(const Duration(milliseconds: 100));
    }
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
        flavor: Flavor.parent,
        appName: 'Munaxa Parent',
        apiBaseUrl: 'http://school.test/api/v1',
      ),
    );
  });

  for (final lang in ['en', 'ar']) {
    for (final dark in [false, true]) {
      final tag = '$lang-${dark ? 'dark' : 'light'}';
      testWidgets(
        'home top $tag',
        (t) => _shoot(t, 'parent-home-top-$tag', lang: lang, dark: dark),
        skip: skip,
      );
      testWidgets(
        'home scrolled $tag',
        (t) => _shoot(t, 'parent-home-scrolled-$tag', lang: lang, dark: dark, scroll: 520),
        skip: skip,
      );
    }
  }
}
