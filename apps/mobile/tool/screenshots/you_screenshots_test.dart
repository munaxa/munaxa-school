// Pictures of the You tab in all four School apps, light, dark and Arabic. Not a test; run:
//   FONT_DIR=<folder with Roboto-*.ttf, NotoSansArabic*.ttf, MaterialIcons-Regular.otf> \
//   OUT_DIR=<folder for the PNGs> flutter test tool/screenshots/you_screenshots_test.dart
import 'dart:io';
import 'dart:ui' as ui;

import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter/services.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:munaxa_mobile/core/config/flavor.dart';
import 'package:munaxa_mobile/core/theme/app_theme.dart';
import 'package:munaxa_mobile/data/auth/identity_form.dart';
import 'package:munaxa_mobile/data/bus/bus_api.dart';
import 'package:munaxa_mobile/data/parent_portal/parent_portal_api.dart';
import 'package:munaxa_mobile/data/student/student_api.dart';
import 'package:munaxa_mobile/data/teacher/teacher_api.dart';
import 'package:munaxa_mobile/features/auth/staff_sign_in_controller.dart';
import 'package:munaxa_mobile/features/driver/driver_shell.dart';
import 'package:munaxa_mobile/features/driver/driver_trip_controller.dart';
import 'package:munaxa_mobile/features/parent_portal/parent_portal_providers.dart';
import 'package:munaxa_mobile/features/parent_portal/parent_you_screen.dart';
import 'package:munaxa_mobile/features/settings/locale_controller.dart';
import 'package:munaxa_mobile/features/student/student_providers.dart';
import 'package:munaxa_mobile/features/student/student_you_screen.dart';
import 'package:munaxa_mobile/features/teacher/teacher_account_screen.dart';
import 'package:munaxa_mobile/features/teacher/teacher_providers.dart';

final _fontDir = Platform.environment['FONT_DIR'];
final _outDir = Platform.environment['OUT_DIR'];
const _identity = 'https://id.test.munaxa.com';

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
  await family('FlutterTest', (n) => n.startsWith('Roboto-') && !n.contains('Italic'));
  await family('MaterialIcons', (n) => n == 'MaterialIcons-Regular.otf');
}

ThemeData _withFonts(ThemeData t) => t.copyWith(
  textTheme: t.textTheme.apply(fontFamily: 'Roboto', fontFamilyFallback: const ['NotoSansArabic']),
);

class _Locale extends LocaleController {
  _Locale(this.lang);
  final String lang;
  @override
  Locale build() => Locale(lang);
}

final _children = [
  ChildSummary.fromJson(const {
    'studentId': 's1',
    'relation': 'MOTHER',
    'isPrimary': true,
    'firstNameEn': 'Lina',
    'lastNameEn': 'Haddad',
    'firstNameAr': 'لينا',
    'lastNameAr': 'حداد',
    'status': 'ACTIVE',
  }),
  ChildSummary.fromJson(const {
    'studentId': 's2',
    'relation': 'MOTHER',
    'isPrimary': true,
    'firstNameEn': 'Omar',
    'lastNameEn': 'Haddad',
    'firstNameAr': 'عمر',
    'lastNameAr': 'حداد',
    'status': 'ACTIVE',
  }),
];

final _childDashboard = ChildDashboard.fromJson(const {
  'student': {'id': 's1'},
  'attendanceLast30Days': {'PRESENT': 19, 'LATE': 1},
  'upcomingHomework': 2,
  'outstandingBalance': '120.000',
  'pendingLeaveRequests': 0,
  'upcomingPtmBookings': 0,
  'documentCount': 3,
  'unreadNotifications': 1,
});

final _omarDashboard = ChildDashboard.fromJson(const {
  'student': {'id': 's2'},
  'attendanceLast30Days': {'PRESENT': 20},
  'upcomingHomework': 0,
  'outstandingBalance': '0.000',
  'pendingLeaveRequests': 0,
  'upcomingPtmBookings': 0,
  'documentCount': 0,
  'unreadNotifications': 0,
});

final _teacher = TeacherProfile.fromJson(const {
  'firstNameEn': 'Rana',
  'lastNameEn': 'Khalil',
  'firstNameAr': 'رنا',
  'lastNameAr': 'خليل',
  'classCount': 2,
  'specialization': 'Mathematics',
});

final _driver = DriverHome.fromJson(const {
  'driver': {
    'firstNameEn': 'Khaled',
    'lastNameEn': 'Haddad',
    'firstNameAr': 'خالد',
    'lastNameAr': 'حداد',
  },
  'buses': [
    {
      'id': 'bus-7',
      'plateNumber': '21-48213',
      'label': 'Bus 7',
      'route': {'id': 'r1', 'name': 'North Amman', 'stops': <Object>[]},
    },
  ],
});

var _key = GlobalKey();

Future<void> _pump(WidgetTester tester, Flavor flavor, String lang, bool dark, Widget home) async {
  final staff = flavor == Flavor.teacher || flavor == Flavor.driver;
  AppConfig.init(
    AppConfig(
      flavor: flavor,
      appName: 'Munaxa',
      apiBaseUrl: 'https://school.test.munaxa.com/api/v1',
      munaxaSignInReturn: staff ? 'com.munaxa.teacher://signed-in' : null,
      identityUrl: staff ? _identity : null,
    ),
  );
  // A tall phone, so the whole tab is in one picture.
  tester.view.physicalSize = const Size(1170, 4500);
  tester.view.devicePixelRatio = 3;
  _key = GlobalKey();
  await tester.pumpWidget(
    ProviderScope(
      key: UniqueKey(),
      overrides: [
        localeProvider.overrideWith(() => _Locale(lang)),
        if (staff)
          identityFormProvider.overrideWithValue(
            IdentityForm(identityUrl: _identity, clientId: 'school-mobile', dio: Dio()),
          )
        else
          identityFormProvider.overrideWithValue(null),
        childrenProvider.overrideWith((ref) async => _children),
        childDashboardProvider.overrideWith((ref) async => _childDashboard),
        childDashboardForProvider.overrideWith(
          (ref, id) async => id == 's1' ? _childDashboard : _omarDashboard,
        ),
        studentDashboardProvider.overrideWith(
          (ref) async => const StudentDashboard(
            studentId: 's1',
            upcomingHomework: 0,
            totalPoints: 0,
            level: 1,
            achievementCount: 0,
            unreadNotifications: 0,
            firstNameEn: 'Lina',
            firstNameAr: 'لينا',
          ),
        ),
        teacherProfileProvider.overrideWith((ref) async => _teacher),
        myClassesProvider.overrideWith((ref) async => const <TeacherClass>[]),
        driverHomeProvider.overrideWith((ref) async => _driver),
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
  for (var i = 0; i < 12; i++) {
    await tester.pump(const Duration(milliseconds: 100));
  }
}

Future<void> _shoot(WidgetTester tester, String name) async {
  final boundary = tester.renderObject<RenderRepaintBoundary>(find.byKey(_key));
  final bytes = await tester.runAsync(() async {
    final image = await boundary.toImage(pixelRatio: 2);
    final data = await image.toByteData(format: ui.ImageByteFormat.png);
    return data!.buffer.asUint8List();
  });
  File('$_outDir/$name.png').writeAsBytesSync(bytes!);
}

void main() {
  final skip = _fontDir == null || _outDir == null;

  setUpAll(() async {
    if (skip) return;
    await _loadFonts();
    Directory(_outDir!).createSync(recursive: true);
  });

  testWidgets('You tab in the four School apps', (tester) async {
    final apps = <(String, Flavor, Widget)>[
      ('parent', Flavor.parent, const Scaffold(body: ParentYouTab())),
      ('student', Flavor.student, const StudentYouScreen()),
      ('teacher', Flavor.teacher, const Scaffold(body: TeacherAccountTab())),
      ('driver', Flavor.driver, const Scaffold(body: DriverYouTab())),
    ];
    for (final (name, flavor, home) in apps) {
      for (final (lang, dark) in [('en', false), ('en', true), ('ar', false)]) {
        await _pump(tester, flavor, lang, dark, home);
        await _shoot(tester, '$name-you-$lang-${dark ? 'dark' : 'light'}');
      }
    }
    await tester.pumpWidget(const SizedBox());
  }, skip: skip);
}
