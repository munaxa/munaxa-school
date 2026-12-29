import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:munaxa_mobile/core/config/flavor.dart';
import 'package:munaxa_mobile/core/theme/appearance_controller.dart';
import 'package:munaxa_mobile/data/auth/identity_form.dart';
import 'package:munaxa_mobile/data/student/student_api.dart';
import 'package:munaxa_mobile/features/auth/staff_sign_in_controller.dart';
import 'package:munaxa_mobile/features/settings/locale_controller.dart';
import 'package:munaxa_mobile/features/settings/you_items.dart';
import 'package:munaxa_mobile/features/student/student_providers.dart';
import 'package:munaxa_mobile/features/student/student_you_screen.dart';

const _identity = 'https://id.test.munaxa.com';

class _EnglishLocaleController extends LocaleController {
  @override
  Locale build() => const Locale('en');
}

/// The rows the You tab would show, by title.
class _Titles extends ConsumerWidget {
  const _Titles();

  @override
  Widget build(BuildContext context, WidgetRef ref) => ListView(
    children: [
      for (final item in [...youSecurityItems(context, ref), ...youSettingsItems(context, ref)])
        ListTile(key: item.key, title: Text(item.title)),
    ],
  );
}

void main() {
  testWidgets('Student You: password, delete, privacy, language, appearance; no two-step', (
    tester,
  ) async {
    AppConfig.init(
      const AppConfig(
        flavor: Flavor.student,
        appName: 'Munaxa Student',
        apiBaseUrl: 'http://school.test/api/v1',
      ),
    );
    final container = ProviderContainer(
      overrides: [
        localeProvider.overrideWith(_EnglishLocaleController.new),
        studentDashboardProvider.overrideWith(
          (ref) async => const StudentDashboard(
            studentId: 's1',
            upcomingHomework: 0,
            totalPoints: 0,
            level: 1,
            achievementCount: 0,
            unreadNotifications: 0,
            firstNameEn: 'Lina',
          ),
        ),
      ],
    );
    addTearDown(container.dispose);
    await tester.pumpWidget(
      UncontrolledProviderScope(
        container: container,
        child: const MaterialApp(home: StudentYouScreen()),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.text('Lina'), findsOneWidget);
    expect(find.text('Change password'), findsOneWidget);
    expect(find.text('How to delete my account'), findsOneWidget);
    expect(find.text('Privacy policy'), findsOneWidget);
    expect(find.text('Language'), findsOneWidget);
    expect(find.text('Appearance'), findsOneWidget);
    expect(find.text('Version 1.0.0', skipOffstage: false), findsOneWidget);
    // Families sign in with the School password: no Munaxa two-step or passkeys.
    expect(find.text('Two-step verification'), findsNothing);
    expect(find.text('Passkeys'), findsNothing);

    // Student follows the phone until a choice is made; Dark is kept.
    expect(container.read(appearanceProvider), ThemeMode.system);
    await tester.tap(find.text('Appearance'));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('you-choice-ThemeMode.dark')));
    await tester.pumpAndSettle();
    expect(container.read(appearanceProvider), ThemeMode.dark);
    expect(find.text('Dark'), findsOneWidget);

    await tester.tap(find.text('Language'));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('you-choice-ar')));
    await tester.pumpAndSettle();
    expect(container.read(localeProvider).languageCode, 'ar');
    expect(find.text('كيف أحذف حسابي'), findsOneWidget);
  });

  testWidgets('Teacher You: Munaxa password and passkeys, no two-step', (tester) async {
    AppConfig.init(
      const AppConfig(
        flavor: Flavor.teacher,
        appName: 'Munaxa Teacher',
        apiBaseUrl: 'https://school.test.munaxa.com/api/v1',
        munaxaSignInReturn: 'com.munaxa.teacher://signed-in',
        identityUrl: _identity,
      ),
    );
    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          localeProvider.overrideWith(_EnglishLocaleController.new),
          identityFormProvider.overrideWithValue(
            IdentityForm(identityUrl: _identity, clientId: 'school-mobile', dio: Dio()),
          ),
        ],
        child: const MaterialApp(home: Scaffold(body: _Titles())),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.text('Change password'), findsOneWidget);
    // School has no two-step setting (owner, 29 Dec 2026).
    expect(find.text('Two-step verification'), findsNothing);
    expect(find.text('Passkeys'), findsOneWidget);
    expect(find.text('How to delete my account'), findsOneWidget);
    expect(find.text('Privacy policy'), findsOneWidget);

    expect(
      passkeysPage('ar').toString(),
      'https://id.test.munaxa.com/api/auth/passkeys?lang=ar&product=school',
    );
    expect(privacyPolicyPage('ar').toString(), 'https://www.munaxa.com/privacy/school-app#arabic');
    expect(privacyPolicyPage('en').toString(), 'https://www.munaxa.com/privacy/school-app');
    expect(deleteAccountPage('en').toString(), 'https://www.munaxa.com/delete-account');
  });
}
