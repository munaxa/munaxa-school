import 'package:flutter_test/flutter_test.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:munaxa_mobile/app.dart';
import 'package:munaxa_mobile/core/config/flavor.dart';
import 'package:munaxa_mobile/data/auth/token_storage.dart';
import 'package:munaxa_mobile/features/auth/auth_providers.dart';

/// A token store with no persisted session, so the app boots to the login screen
/// without touching platform secure storage or the network.
class _EmptyTokenStorage implements TokenStorage {
  @override
  Future<String?> readAccess() async => null;
  @override
  Future<String?> readRefresh() async => null;
  @override
  Future<void> save({required String access, required String refresh}) async {}
  @override
  Future<void> clear() async {}
}

void main() {
  testWidgets('Boots to the sign-in screen when there is no session', (tester) async {
    AppConfig.init(
      const AppConfig(
        flavor: Flavor.parent,
        appName: 'Munaxa Parent',
        apiBaseUrl: 'http://localhost:4000/api/v1',
      ),
    );

    await tester.pumpWidget(
      ProviderScope(
        overrides: [tokenStorageProvider.overrideWithValue(_EmptyTokenStorage())],
        child: const MunaxaApp(),
      ),
    );
    await tester.pumpAndSettle();

    // Only the button says Sign in: no title over the form, as in Munaxa Work (owner, 29 Dec 2026).
    expect(find.text('Sign in'), findsOneWidget);
    expect(find.text('Email or username'), findsOneWidget);
    // Parents sign in with the School password; the school code is one tap away.
    expect(find.text('I have a school code'), findsOneWidget);
    expect(find.text('Sign in with Microsoft or Google'), findsNothing);
  });

  testWidgets(
    'A teacher app built without Identity signs in in the browser, no school code first',
    (tester) async {
      AppConfig.init(
        const AppConfig(
          flavor: Flavor.teacher,
          appName: 'Munaxa Teacher',
          apiBaseUrl: 'http://localhost:4000/api/v1',
          munaxaSignInReturn: 'com.munaxa.teacher://signed-in',
        ),
      );

      await tester.pumpWidget(
        ProviderScope(
          overrides: [tokenStorageProvider.overrideWithValue(_EmptyTokenStorage())],
          child: const MunaxaApp(),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('Sign in with Munaxa'), findsOneWidget);
      expect(find.text('School code'), findsNothing);
      expect(find.text('I have a school code'), findsOneWidget);
      expect(find.text('Email or username'), findsNothing);
    },
  );

  testWidgets('A teacher app with Identity asks for the email and password on its own screen', (
    tester,
  ) async {
    AppConfig.init(
      const AppConfig(
        flavor: Flavor.teacher,
        appName: 'Munaxa Teacher',
        apiBaseUrl: 'https://school.test.munaxa.com/api/v1',
        munaxaSignInReturn: 'com.munaxa.teacher://signed-in',
        identityUrl: 'https://id.test.munaxa.com',
      ),
    );

    await tester.pumpWidget(
      ProviderScope(
        overrides: [tokenStorageProvider.overrideWithValue(_EmptyTokenStorage())],
        child: const MunaxaApp(),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.text('Munaxa Teacher'), findsOneWidget);
    expect(find.text('Email'), findsOneWidget);
    expect(find.text('Password'), findsOneWidget);
    expect(find.text('Sign in with Microsoft or Google'), findsOneWidget);
    expect(find.text('Forgot your password?'), findsOneWidget);
    expect(find.text('School code'), findsNothing);
  });
}
