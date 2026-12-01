import 'bootstrap.dart';
import 'core/config/flavor.dart';

/// Entry point for the Munaxa Driver app (live bus tracking). Run with:
///   flutter run --flavor driver -t lib/main_driver.dart
Future<void> main() async {
  await bootstrap(
    const AppConfig(
      flavor: Flavor.driver,
      appName: 'Munaxa Driver',
      apiBaseUrl: String.fromEnvironment('API_URL', defaultValue: 'http://localhost:4000/api/v1'),
      // Drivers are staff: they sign in with Munaxa, like teachers.
      munaxaSignInReturn: String.fromEnvironment(
        'MUNAXA_SIGN_IN_RETURN',
        defaultValue: 'com.munaxa.driver://signed-in',
      ),
    ),
  );
}
