// Design screenshots of the sign-in screens (staff apps on their own screen, the two-step code, a
// refusal, the parent app), in English and Arabic, at a 390 x 844 phone size. Not part of
// `flutter test`: run it on its own with real fonts:
//
//   FONT_DIR=<folder with Roboto-*.ttf, NotoSansArabic_*.ttf, MaterialIcons-Regular.otf> \
//   OUT_DIR=<folder for the PNGs> flutter test tool/screenshots/sign_in_screenshots_test.dart
import 'dart:io';
import 'dart:ui' as ui;

import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter/services.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:munaxa_mobile/core/config/flavor.dart';
import 'package:munaxa_mobile/core/theme/app_theme.dart';
import 'package:munaxa_mobile/data/auth/identity_form.dart';
import 'package:munaxa_mobile/features/auth/login_screen.dart';
import 'package:munaxa_mobile/features/auth/staff_sign_in_controller.dart';
import 'package:munaxa_mobile/features/settings/locale_controller.dart';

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
);

class _Fixed extends StaffSignInController {
  _Fixed(this.fixed);
  final StaffSignInState fixed;
  @override
  StaffSignInState build() => fixed;
}

class _Locale extends LocaleController {
  _Locale(this.lang);
  final String lang;
  @override
  Locale build() => Locale(lang);
}

final _key = GlobalKey();

Future<void> _shoot(
  WidgetTester tester,
  String name, {
  required String lang,
  StaffSignInState state = const StaffSignInState(),
}) async {
  tester.view.physicalSize = const Size(1170, 2532);
  tester.view.devicePixelRatio = 3;
  await tester.pumpWidget(
    ProviderScope(
      overrides: [
        localeProvider.overrideWith(() => _Locale(lang)),
        staffSignInProvider.overrideWith(() => _Fixed(state)),
      ],
      child: RepaintBoundary(
        key: _key,
        child: MaterialApp(
          debugShowCheckedModeBanner: false,
          theme: _withFonts(AppTheme.light),
          darkTheme: _withFonts(AppTheme.dark),
          themeMode: ThemeMode.dark,
          locale: Locale(lang),
          supportedLocales: const [Locale('en'), Locale('ar')],
          localizationsDelegates: GlobalMaterialLocalizations.delegates,
          home: const LoginScreen(),
        ),
      ),
    ),
  );
  await tester.runAsync(() async {
    final element = tester.element(find.byType(LoginScreen));
    await precacheImage(const AssetImage('assets/munaxa-logo-light.png'), element);
    await precacheImage(const AssetImage('assets/munaxa-logo-dark.png'), element);
    await precacheImage(const AssetImage('assets/munaxa-symbol.png'), element);
  });
  for (var i = 0; i < 6; i++) {
    await tester.pump(const Duration(milliseconds: 100));
  }
  final boundary = tester.renderObject<RenderRepaintBoundary>(find.byKey(_key));
  final bytes = await tester.runAsync(() async {
    final image = await boundary.toImage(pixelRatio: 1);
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
    await _loadFonts();
    Directory(_outDir!).createSync(recursive: true);
  });

  void staff(Flavor flavor, String name) => AppConfig.init(
    AppConfig(
      flavor: flavor,
      appName: name,
      apiBaseUrl: 'https://school.test.munaxa.com/api/v1',
      munaxaSignInReturn: 'com.munaxa.${flavor.name}://signed-in',
      identityUrl: 'https://id.test.munaxa.com',
    ),
  );

  testWidgets('sign-in screens', (tester) async {
    for (final lang in ['en', 'ar']) {
      staff(Flavor.teacher, 'Munaxa Teacher');
      await _shoot(tester, '1-teacher-sign-in-$lang', lang: lang);
      await _shoot(
        tester,
        '2-teacher-two-step-$lang',
        lang: lang,
        state: const StaffSignInState(
          stage: StaffSignInStage.twoStep,
          challenge: 'challenge',
          error: 'invalid_code',
        ),
      );
      await _shoot(
        tester,
        '3-teacher-wrong-password-$lang',
        lang: lang,
        state: const StaffSignInState(error: 'invalid_credentials'),
      );
      await _shoot(
        tester,
        '4-teacher-set-up-two-step-$lang',
        lang: lang,
        state: const StaffSignInState(error: 'two_step_setup_required'),
      );
      await _shoot(
        tester,
        '5-choose-organisation-$lang',
        lang: lang,
        state: const StaffSignInState(
          stage: StaffSignInStage.organization,
          choice: 'choice',
          organizations: [
            OrganizationOption(key: 'munaxa-group', name: 'Munaxa Demo School'),
            OrganizationOption(key: 'al-amal', name: 'Al Amal School'),
          ],
        ),
      );
      staff(Flavor.driver, 'Munaxa Driver');
      await _shoot(tester, '6-driver-sign-in-$lang', lang: lang);
      AppConfig.init(
        const AppConfig(
          flavor: Flavor.parent,
          appName: 'Munaxa Parent',
          apiBaseUrl: 'https://school.test.munaxa.com/api/v1',
        ),
      );
      await _shoot(tester, '7-parent-sign-in-$lang', lang: lang);
    }
  }, skip: skip);
}
