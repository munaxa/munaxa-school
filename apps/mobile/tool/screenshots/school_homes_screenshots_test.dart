// Design screenshots of the Student, Teacher and Driver apps' first screen, English light and Arabic
// dark, at a 390 x 844 phone size (also a tall one to see the whole page). Not part of
// `flutter test`: run it on its own with real fonts:
//
//   FONT_DIR=<folder with Roboto-*.ttf, NotoSansArabic_*.ttf, MaterialIcons-Regular.otf> \
//   OUT_DIR=<folder for the PNGs> flutter test tool/screenshots/school_homes_screenshots_test.dart
//
// Sample people and figures are made up.
import 'dart:io';
import 'dart:ui' as ui;

import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter/services.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:intl/date_symbol_data_local.dart';
import 'package:intl/intl.dart';
import 'package:munaxa_mobile/core/config/flavor.dart';
import 'package:munaxa_mobile/core/theme/app_theme.dart';
import 'package:munaxa_mobile/features/driver/driver_shell.dart';
import 'package:munaxa_mobile/features/student/student_shell.dart';
import 'package:munaxa_mobile/features/teacher/teacher_shell.dart';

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

Future<void> _shoot(
  WidgetTester tester,
  String name, {
  required Widget home,
  required List<Override> overrides,
  required String lang,
  required bool dark,
  double height = 844,
}) async {
  tester.view.physicalSize = Size(1170, height * 3);
  tester.view.devicePixelRatio = 3;
  tester.view.padding = const FakeViewPadding(top: 141, bottom: 102);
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
  for (var i = 0; i < 10; i++) {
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
  final now = DateTime.now();
  final today = DateFormat('yyyy-MM-dd').format(now);
  final inDays = (int n) => DateFormat('yyyy-MM-dd').format(now.add(Duration(days: n)));
  const days = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'];
  final dayKey = days[now.weekday - 1];

  setUpAll(() async {
    if (skip) return;
    await initializeDateFormatting('en');
    await initializeDateFormatting('ar');
    await _loadFonts();
    Directory(_outDir!).createSync(recursive: true);
  });

  void config(Flavor flavor, String name) =>
      AppConfig.init(AppConfig(flavor: flavor, appName: name, apiBaseUrl: 'http://school.test/api/v1'));

  final classes = [
    for (final (n, start, end, subject) in [
      (1, '07:45', '08:30', 'Mathematics'),
      (2, '08:35', '09:20', 'Arabic'),
      (3, '09:40', '10:25', 'English'),
      (4, '10:30', '11:15', 'Science'),
      (5, '11:35', '12:20', 'Art'),
    ])
      {
        'id': 'c$n',
        'dayOfWeek': dayKey,
        'classNumber': n,
        'startTime': start,
        'endTime': end,
        'subjectName': subject,
        'teacherName': 'Rana Saleh',
      },
  ];

  FakeBusSchool studentFake() => FakeBusSchool({
    '/me/dashboard': (_) => (
      200,
      {
        'student': {'id': 'lina', 'firstNameEn': 'Lina', 'firstNameAr': 'لينا'},
        'upcomingHomework': 3,
        'unreadNotifications': 2,
        'gamification': {'totalPoints': 340, 'level': 4, 'achievementCount': 3},
      },
    ),
    '/me/timetable': (_) => (
      200,
      [
        {'dayOfWeek': dayKey, 'classes': classes, 'breaks': []},
      ],
    ),
    '/me/homework': (_) => (
      200,
      [
        {'id': 'h1', 'subject': 'Mathematics', 'title': 'Fractions, page 44', 'dueDate': inDays(1)},
        {'id': 'h2', 'subject': 'English', 'title': 'Unit 3 words', 'dueDate': inDays(2)},
        {'id': 'h3', 'subject': 'Science', 'title': 'Plant cells drawing', 'dueDate': inDays(3)},
      ],
    ),
    '/me/exams': (_) => (
      200,
      [
        {
          'id': 'e1',
          'title': 'First semester exams',
          'entries': [
            {'date': inDays(5), 'subject': 'Science', 'material': 'Pages 28 to 58'},
            {'date': inDays(7), 'subject': 'Arabic', 'material': 'Units 1 to 3'},
          ],
        },
      ],
    ),
    '/me/class-days': (_) => (
      200,
      [
        {
          'id': 'd1',
          'date': today,
          'entries': [
            {'subject': 'Mathematics', 'text': 'Solved student book pages 91 and 92.'},
            {'subject': 'Arabic', 'text': 'Studied the booklet, pages 24 to 26.'},
          ],
        },
      ],
    ),
    '/notifications/me/unread-count': (_) => (200, {'count': 2}),
  });

  FakeBusSchool teacherFake() => FakeBusSchool({
    '/teacher/me': (_) => (
      200,
      {
        'firstNameEn': 'Rana',
        'lastNameEn': 'Saleh',
        'firstNameAr': 'رنا',
        'lastNameAr': 'صالح',
        'classCount': 3,
        'specialization': 'Mathematics',
      },
    ),
    '/teacher/classes': (_) => (
      200,
      [
        for (final (id, sec, grade, gradeAr, n) in [
          ('s6b', 'B', 'Grade 6', 'الصف السادس', 28),
          ('s7a', 'A', 'Grade 7', 'الصف السابع', 26),
          ('s8c', 'C', 'Grade 8', 'الصف الثامن', 30),
        ])
          {
            'sectionId': id,
            'sectionName': sec,
            'gradeNameEn': grade,
            'gradeNameAr': gradeAr,
            'studentCount': n,
            'subjects': ['Mathematics'],
          },
      ],
    ),
    '/teacher/timetable': (_) {
      Map<String, dynamic> lesson(
        int n,
        String start,
        String end,
        String sec,
        String grade,
        String gradeAr,
        bool taken,
      ) => {
        'classNumber': n,
        'startTime': start,
        'endTime': end,
        'subjectName': 'Mathematics',
        'status': 'SCHEDULED',
        'sectionId': sec,
        'sectionName': sec.substring(2).toUpperCase(),
        'gradeNameEn': grade,
        'gradeNameAr': gradeAr,
        'attendanceTaken': taken,
      };
      final l1 = lesson(1, '07:45', '08:30', 's6b', 'Grade 6', 'الصف السادس', true);
      final l3 = lesson(3, '09:40', '10:25', 's7a', 'Grade 7', 'الصف السابع', false);
      final l5 = lesson(5, '11:35', '12:20', 's8c', 'Grade 8', 'الصف الثامن', false);
      return (
        200,
        {
          'date': today,
          'classes': [l1, l3, l5],
          'live': {'state': 'IN_CLASS', 'current': l3},
        },
      );
    },
    '/teacher/homework': (_) => (
      200,
      [
        {
          'id': 'th1',
          'sectionId': 's6b',
          'subject': 'Mathematics',
          'title': 'Fractions, page 44',
          'dueDate': inDays(1),
          'mine': true,
          'markedCount': 12,
        },
      ],
    ),
    '/notifications/me/unread-count': (_) => (200, {'count': 1}),
  });

  for (final (lang, dark) in [('en', false), ('ar', true)]) {
    final tag = '$lang-${dark ? 'dark' : 'light'}';
    for (final tall in [false, true]) {
      final size = tall ? '-full' : '';
      final h = tall ? 1500.0 : 844.0;
      testWidgets('student $tag$size', skip: skip, (t) async {
        config(Flavor.student, 'Munaxa Student');
        await _shoot(
          t,
          'student$size-$tag',
          home: const StudentShell(),
          overrides: busOverrides(studentFake(), lang: lang),
          lang: lang,
          dark: dark,
          height: h,
        );
      });
      testWidgets('teacher $tag$size', skip: skip, (t) async {
        config(Flavor.teacher, 'Munaxa Teacher');
        await _shoot(
          t,
          'teacher$size-$tag',
          home: const TeacherShell(),
          overrides: busOverrides(teacherFake(), lang: lang),
          lang: lang,
          dark: dark,
          height: h,
        );
      });
      testWidgets('driver $tag$size', skip: skip, (t) async {
        config(Flavor.driver, 'Munaxa Driver');
        await _shoot(
          t,
          'driver$size-$tag',
          home: DriverShell(now: DateTime(now.year, now.month, now.day, 6, 40)),
          overrides: busOverrides(
            FakeBusSchool({'/driver/me': (_) => (200, driverHome(round: null))}),
            lang: lang,
          ),
          lang: lang,
          dark: dark,
          height: h,
        );
      });
    }
  }
}
