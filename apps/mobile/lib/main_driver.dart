import 'bootstrap.dart';
import 'core/config/flavor.dart';

/// Entry point for the Munaxa Driver app (live bus tracking). Run with:
///   flutter run --flavor driver -t lib/main_driver.dart
Future<void> main() async {
  await bootstrap(
    AppConfig(
      flavor: Flavor.driver,
      appName: 'Munaxa Driver',
      apiBaseUrl: const String.fromEnvironment(
        'API_URL',
        defaultValue: 'http://localhost:4000/api/v1',
      ),
      // Drivers are staff: they sign in with Munaxa, like teachers.
      munaxaSignInReturn: const String.fromEnvironment(
        'MUNAXA_SIGN_IN_RETURN',
        defaultValue: 'com.munaxa.driver://signed-in',
      ),
      // The app's own sign-in screen talks to Munaxa Identity here (https only).
      identityUrl: AppConfig.identityFrom(const String.fromEnvironment('IDENTITY_URL')),
    ),
  );
}
