// Design screenshots of the Teacher app (Today, Classes, a class page with its four folder tabs,
// Homework, Messages, You), in English and Arabic, light and dark, at a 390 x 844 phone size, from
// a fake school. Not part of `flutter test`: run it on its own with real fonts:
//
//   FONT_DIR=<folder with Roboto-*.ttf, NotoSansArabic*.ttf, MaterialIcons-Regular.otf> \
//   OUT_DIR=<folder for the PNGs> flutter test tool/screenshots/teacher_screenshots_test.dart
import 'dart:io';
import 'dart:ui' as ui;

import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter/services.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:intl/date_symbol_data_local.dart';
import 'package:munaxa_mobile/core/config/flavor.dart';
import 'package:munaxa_mobile/core/theme/app_theme.dart';
import 'package:munaxa_mobile/data/auth/token_storage.dart';
import 'package:munaxa_mobile/data/teacher/teacher_api.dart';
import 'package:munaxa_mobile/features/auth/auth_providers.dart';
import 'package:munaxa_mobile/features/settings/locale_controller.dart';
import 'package:munaxa_mobile/features/teacher/teacher_class_detail_screen.dart';
import 'package:munaxa_mobile/features/teacher/teacher_shell.dart';
import 'package:munaxa_mobile/features/teacher/teacher_ui.dart';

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
  // Text with no family of its own (button labels) falls back to the test font, which draws boxes.
  await family('FlutterTest', (n) => n.startsWith('Roboto-') && !n.contains('Italic'));
  await family('MaterialIcons', (n) => n == 'MaterialIcons-Regular.otf');
}

ThemeData _withFonts(ThemeData t) => t.copyWith(
  textTheme: t.textTheme.apply(fontFamily: 'Roboto', fontFamilyFallback: const ['NotoSansArabic']),
);

class _NoTokens implements TokenStorage {
  @override
  Future<String?> readAccess() async => 'token';
  @override
  Future<String?> readRefresh() async => null;
  @override
  Future<void> save({required String access, required String refresh}) async {}
  @override
  Future<void> clear() async {}
}

class _Locale extends LocaleController {
  _Locale(this.lang);
  final String lang;
  @override
  Locale build() => Locale(lang);
}

Map<String, Object> _student(String id, String fe, String le, String fa, String la) => {
  'id': id,
  'firstNameEn': fe,
  'lastNameEn': le,
  'firstNameAr': fa,
  'lastNameAr': la,
};

final _students = [
  _student('s1', 'Lina', 'Haddad', 'لينا', 'حداد'),
  _student('s2', 'Omar', 'Khalil', 'عمر', 'خليل'),
  _student('s3', 'Sara', 'Nasser', 'سارة', 'ناصر'),
  _student('s4', 'Yousef', 'Saleh', 'يوسف', 'صالح'),
  _student('s5', 'Maya', 'Odeh', 'مايا', 'عودة'),
  _student('s6', 'Kareem', 'Hamdan', 'كريم', 'حمدان'),
  _student('s7', 'Noor', 'Masri', 'نور', 'المصري'),
];

const _classes = [
  {
    'sectionId': 'sec-5a',
    'sectionName': 'A',
    'gradeNameEn': 'Grade 5',
    'gradeNameAr': 'الصف الخامس',
    'studentCount': 28,
    'subjects': ['Mathematics'],
    'anySubject': false,
    'classTeacher': true,
  },
  {
    'sectionId': 'sec-5b',
    'sectionName': 'B',
    'gradeNameEn': 'Grade 5',
    'gradeNameAr': 'الصف الخامس',
    'studentCount': 26,
    'subjects': ['Mathematics'],
    'anySubject': false,
  },
  {
    'sectionId': 'sec-6a',
    'sectionName': 'A',
    'gradeNameEn': 'Grade 6',
    'gradeNameAr': 'الصف السادس',
    'studentCount': 30,
    'subjects': ['Mathematics', 'Science'],
    'anySubject': false,
  },
];

String _hm(int minutes) {
  final m = minutes.clamp(0, 23 * 60 + 59);
  return '${(m ~/ 60).toString().padLeft(2, '0')}:${(m % 60).toString().padLeft(2, '0')}';
}

String _iso(DateTime d) => DateTime.utc(d.year, d.month, d.day).toIso8601String();

class _FakeSchool extends Interceptor {
  @override
  void onRequest(RequestOptions options, RequestInterceptorHandler handler) {
    final path = options.path;
    final now = DateTime.now();
    final base = now.hour * 60 + now.minute;
    Map<String, Object?> lesson(
      int n,
      int start,
      String sec,
      String grade,
      String gradeAr,
      String name, {
      String status = 'SCHEDULED',
      bool taken = false,
      String subject = 'Mathematics',
    }) => {
      'classNumber': n,
      'startTime': _hm(start),
      'endTime': _hm(start + 45),
      'subjectName': subject,
      'status': status,
      'sectionId': sec,
      'sectionName': name,
      'gradeNameEn': grade,
      'gradeNameAr': gradeAr,
      'attendanceTaken': taken,
    };
    final lessons = [
      lesson(1, base - 160, 'sec-5a', 'Grade 5', 'الصف الخامس', 'A', taken: true),
      lesson(
        2,
        base - 110,
        'sec-6a',
        'Grade 6',
        'الصف السادس',
        'A',
        taken: true,
        subject: 'Science',
      ),
      lesson(3, base - 20, 'sec-5b', 'Grade 5', 'الصف الخامس', 'B'),
      lesson(5, base + 50, 'sec-6a', 'Grade 6', 'الصف السادس', 'A'),
      lesson(6, base + 100, 'sec-5a', 'Grade 5', 'الصف الخامس', 'A', status: 'CANCELLED'),
    ];
    Object? body;
    if (path == '/teacher/me') {
      body = {
        'firstNameEn': 'Rana',
        'lastNameEn': 'Saleh',
        'firstNameAr': 'رنا',
        'lastNameAr': 'صالح',
        'classCount': 3,
        'specialization': 'Mathematics',
      };
    } else if (path == '/teacher/classes') {
      body = _classes;
    } else if (path == '/teacher/timetable') {
      body = {
        'date': options.queryParameters['date'],
        'live': {'state': 'IN_CLASS', 'current': lessons[2]},
        'classes': lessons,
      };
    } else if (path == '/teacher/homework') {
      final d = DateTime.now();
      body = [
        {
          'id': 'hw1',
          'sectionId': 'sec-5a',
          'subject': 'Mathematics',
          'title': 'Fractions, page 44',
          'dueDate': _iso(d.subtract(const Duration(days: 1))),
          'mine': true,
          'markedCount': 19,
        },
        {
          'id': 'hw2',
          'sectionId': 'sec-6a',
          'subject': 'Science',
          'title': 'Plant cells drawing',
          'dueDate': _iso(d),
          'mine': true,
          'markedCount': 4,
        },
        {
          'id': 'hw3',
          'sectionId': 'sec-5b',
          'subject': 'Mathematics',
          'title': 'Times tables 6 to 9',
          'dueDate': _iso(d.add(const Duration(days: 2))),
          'mine': true,
          'markedCount': 0,
        },
        {
          'id': 'hw4',
          'sectionId': 'sec-5a',
          'subject': 'Mathematics',
          'title': 'Decimals worksheet',
          'dueDate': _iso(d.subtract(const Duration(days: 8))),
          'mine': true,
          'markedCount': 28,
        },
      ];
    } else if (RegExp(r'^/teacher/classes/[^/]+/students$').hasMatch(path)) {
      body = _students;
    } else if (RegExp(r'^/teacher/classes/[^/]+/behavior$').hasMatch(path)) {
      final d = DateTime.now();
      body = [
        {
          'id': 'n1',
          'type': 'POSITIVE',
          'title': 'Helped a classmate with fractions',
          'points': 2,
          'date': _iso(d),
          'student': _students[0],
        },
        {
          'id': 'n2',
          'type': 'NEGATIVE',
          'title': 'Did not bring the maths book',
          'points': -1,
          'date': _iso(d.subtract(const Duration(days: 2))),
          'student': _students[3],
        },
        {
          'id': 'n3',
          'type': 'NEUTRAL',
          'title': 'Moved to the front row',
          'points': 0,
          'date': _iso(d.subtract(const Duration(days: 5))),
          'student': _students[5],
        },
      ];
    } else if (RegExp(r'^/teacher/classes/[^/]+/grades$').hasMatch(path)) {
      Map<String, Object> rec(String s, String kind, String name, int score, int max) => {
        'studentId': s,
        'subject': 'Mathematics',
        'assessment': name,
        'score': '$score',
        'maxScore': '$max',
        'examKind': kind,
      };
      body = {
        'students': _students,
        'records': [
          for (final (i, s) in _students.indexed)
            rec(s['id']! as String, 'FIRST_MONTH', 'First month exam', 14 + i % 6, 20),
          for (final s in _students.take(4))
            rec(s['id']! as String, 'SECOND_MONTH', 'Second month exam', 16, 20),
        ],
        'exams': [
          {'kind': 'FIRST_MONTH', 'maxMark': 20},
          {'kind': 'SECOND_MONTH', 'maxMark': 20},
          {'kind': 'PARTICIPATION', 'maxMark': 20},
          {'kind': 'FINAL', 'maxMark': 40},
        ],
        'semesters': [
          {'id': 'sem1', 'name': 'First semester', 'sequence': 1},
          {'id': 'sem2', 'name': 'Second semester', 'sequence': 2},
        ],
        'currentSemesterId': 'sem1',
      };
    } else if (path.startsWith('/attendance/students')) {
      body = [
        for (final st in _students)
          {
            'studentId': st['id'],
            'status': switch (st['id']) {
              's2' => 'LATE',
              's5' => 'ABSENT',
              _ => 'PRESENT',
            },
          },
      ];
    } else if (path == '/teacher/messages/sent') {
      final d = DateTime.now().toUtc();
      body = [
        {
          'id': 'm1',
          'title': 'Maths quiz on Sunday',
          'body': 'Please revise fractions, pages 40 to 44.',
          'createdAt': d.subtract(const Duration(hours: 3)).toIso8601String(),
          'sectionId': 'sec-5a',
        },
        {
          'id': 'm2',
          'title': 'Science trip form',
          'body': 'Please sign and send the form back by Thursday.',
          'createdAt': d.subtract(const Duration(days: 2)).toIso8601String(),
          'sectionId': 'sec-6a',
        },
      ];
    } else if (path == '/notifications/me/unread-count') {
      body = {'count': 2};
    } else if (path == '/notifications/me') {
      final d = DateTime.now().toUtc();
      body = [
        {
          'id': 'a1',
          'title': 'Staff meeting moved to Thursday',
          'body': 'The staff meeting is now on Thursday at 1:30 in the library.',
          'createdAt': d.subtract(const Duration(hours: 1)).toIso8601String(),
          'category': 'ANNOUNCEMENT',
        },
        {
          'id': 'a2',
          'title': 'Marks due next week',
          'body': 'Please enter the second month exam marks by Tuesday.',
          'createdAt': d.subtract(const Duration(hours: 5)).toIso8601String(),
          'category': 'ANNOUNCEMENT',
        },
        {
          'id': 'a3',
          'title': 'Winter break dates',
          'body': 'School closes on 1 January and opens on 12 January.',
          'createdAt': d.subtract(const Duration(days: 3)).toIso8601String(),
          'readAt': d.toIso8601String(),
          'category': 'ANNOUNCEMENT',
        },
      ];
    } else {
      body = <Object>[];
    }
    handler.resolve(Response(requestOptions: options, statusCode: 200, data: body));
  }
}

var _key = GlobalKey();

Future<void> _pumpApp(WidgetTester tester, String lang, bool dark, Widget home) async {
  tester.view.physicalSize = const Size(1170, 2532);
  tester.view.devicePixelRatio = 3;
  _key = GlobalKey();
  final dio = Dio(BaseOptions(baseUrl: 'http://school.test/api/v1'))
    ..interceptors.add(_FakeSchool());
  await tester.pumpWidget(
    ProviderScope(
      key: UniqueKey(),
      overrides: [
        tokenStorageProvider.overrideWithValue(_NoTokens()),
        localeProvider.overrideWith(() => _Locale(lang)),
        dioProvider.overrideWithValue(dio),
      ],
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
  await _settle(tester);
}

Future<void> _settle(WidgetTester tester) async {
  for (var i = 0; i < 12; i++) {
    await tester.pump(const Duration(milliseconds: 100));
  }
}

Future<void> _shoot(WidgetTester tester, String name) async {
  await _settle(tester);
  final boundary = tester.renderObject<RenderRepaintBoundary>(find.byKey(_key));
  final bytes = await tester.runAsync(() async {
    final image = await boundary.toImage(pixelRatio: 2);
    final data = await image.toByteData(format: ui.ImageByteFormat.png);
    return data!.buffer.asUint8List();
  });
  File('$_outDir/$name.png').writeAsBytesSync(bytes!);
}

Future<void> _tab(WidgetTester tester, int i) async {
  final bar = tester.getRect(find.byType(GlassTabBar).first);
  final rtl =
      Directionality.of(tester.element(find.byType(GlassTabBar).first)) == TextDirection.rtl;
  final slot = bar.width / 5;
  final x = rtl ? bar.right - slot * (i + 0.5) : bar.left + slot * (i + 0.5);
  await tester.tapAt(Offset(x, bar.center.dy));
  await _settle(tester);
}

void main() {
  final skip = _fontDir == null || _outDir == null;

  setUpAll(() async {
    if (skip) return;
    await initializeDateFormatting();
    await _loadFonts();
    Directory(_outDir!).createSync(recursive: true);
    AppConfig.init(
      const AppConfig(
        flavor: Flavor.teacher,
        appName: 'Munaxa Teacher',
        apiBaseUrl: 'http://school.test/api/v1',
      ),
    );
  });

  testWidgets('teacher app screens', (tester) async {
    for (final (lang, dark) in [('en', false), ('en', true), ('ar', false)]) {
      final tag = '$lang-${dark ? 'dark' : 'light'}';
      await _pumpApp(tester, lang, dark, const TeacherShell());
      await _shoot(tester, '1-today-$tag');
      await _tab(tester, 1);
      await _shoot(tester, '2-classes-$tag');
      await _tab(tester, 2);
      await _shoot(tester, '3-homework-$tag');
      await _tab(tester, 3);
      await _shoot(tester, '4-messages-$tag');
      await _tab(tester, 4);
      await _shoot(tester, '5-you-$tag');

      final c = TeacherClass.fromJson(_classes[1]);
      for (final (i, name) in ['attendance', 'homework', 'marks', 'behaviour'].indexed) {
        await _pumpApp(
          tester,
          lang,
          dark,
          TeacherClassDetailScreen(teacherClass: c, period: 3, date: DateTime.now(), initialTab: i),
        );
        await _shoot(tester, '${6 + i}-class-$name-$tag');
      }
    }
    await tester.pumpWidget(const SizedBox());
  }, skip: skip);
}
