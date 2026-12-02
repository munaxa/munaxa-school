import 'bootstrap.dart';
import 'core/config/flavor.dart';

/// Entry point for the Teacher app. Run with:
///   flutter run -t lib/main_teacher.dart
Future<void> main() async {
  await bootstrap(
    AppConfig(
      flavor: Flavor.teacher,
      appName: 'Munaxa Teacher',
      apiBaseUrl: const String.fromEnvironment(
        'API_URL',
        defaultValue: 'http://localhost:4000/api/v1',
      ),
      // Staff sign in with Munaxa. Production uses the app's verified https link; see
      // docs/security/identity-sign-in.md ("The teacher app").
      munaxaSignInReturn: const String.fromEnvironment(
        'MUNAXA_SIGN_IN_RETURN',
        defaultValue: 'com.munaxa.teacher://signed-in',
      ),
      // The app's own sign-in screen talks to Munaxa Identity here (https only).
      identityUrl: AppConfig.identityFrom(const String.fromEnvironment('IDENTITY_URL')),
    ),
  );
}
