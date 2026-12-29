/// Build flavor for the Munaxa mobile apps. One codebase, four audiences.
enum Flavor { parent, student, teacher, driver }

class AppConfig {
  const AppConfig({
    required this.flavor,
    required this.appName,
    required this.apiBaseUrl,
    this.munaxaSignInReturn,
    this.identityUrl,
    this.identityClientId = defaultIdentityClientId,
  });

  /// Identity's native client for the School staff apps (Identity `IDENTITY_NATIVE_CLIENTS`).
  /// Public: an app keeps no secret. Identity lets School's server exchange its sign-ins (ADR-0013).
  static const String defaultIdentityClientId = 'school-mobile';

  final Flavor flavor;
  final String appName;
  final String apiBaseUrl;

  /// Where School returns a "Sign in with Munaxa" to this app (School's
  /// `IDENTITY_APP_REDIRECT_URI`). Null: this app signs in with a password only.
  final String? munaxaSignInReturn;

  /// Munaxa Identity's address (its issuer, e.g. `https://id.test.munaxa.com`), for the staff apps'
  /// own sign-in screen (Identity ADR-0012). Null: they sign in in the browser only.
  final String? identityUrl;

  final String identityClientId;

  /// Whether this app's people sign in with Munaxa (the staff apps: teacher, driver).
  bool get signsInWithMunaxa => munaxaSignInReturn != null;

  /// Whether the email, password and two-step code are typed on the app's own screen. Only when
  /// School's API is https too: the app hands it Identity's access token, which must not travel in
  /// the clear. Otherwise the browser sign-in is used.
  bool get signsInOnOwnScreen =>
      signsInWithMunaxa && identityUrl != null && Uri.tryParse(apiBaseUrl)?.scheme == 'https';

  /// The `--dart-define=IDENTITY_URL=…` value, checked: empty is "none", and anything but an https
  /// address is refused at start, because the sign-in screen sends the password there.
  static String? identityFrom(String value) {
    final trimmed = value.trim();
    if (trimmed.isEmpty) return null;
    final uri = Uri.tryParse(trimmed);
    if (uri == null ||
        uri.scheme != 'https' ||
        uri.host.isEmpty ||
        uri.hasQuery ||
        uri.hasFragment ||
        uri.userInfo.isNotEmpty) {
      throw ArgumentError.value(value, 'IDENTITY_URL', 'must be an https address');
    }
    return trimmed.endsWith('/') ? trimmed.substring(0, trimmed.length - 1) : trimmed;
  }

  static AppConfig? _instance;

  static AppConfig get instance {
    final value = _instance;
    if (value == null) {
      throw StateError('AppConfig has not been initialized. Call AppConfig.init().');
    }
    return value;
  }

  static void init(AppConfig config) => _instance = config;

  /// The config, or null before [init] (some widget tests build screens without one).
  static AppConfig? get maybeInstance => _instance;

  static Flavor? get maybeFlavor => _instance?.flavor;
}
