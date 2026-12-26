import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:firebase_core/firebase_core.dart';
import 'package:firebase_messaging/firebase_messaging.dart';

import '../../data/communication/notifications_api.dart';

/// Background isolate handler. Must be a top-level, entry-point function.
@pragma('vm:entry-point')
Future<void> firebaseMessagingBackgroundHandler(RemoteMessage message) async {
  // No-op: the OS displays the notification. Tapping routes via onMessageOpenedApp.
}

/// The app's Firebase settings, given at build time (as the Munaxa Work app does):
/// `--dart-define=FIREBASE_API_KEY=… FIREBASE_APP_ID=… FIREBASE_MESSAGING_SENDER_ID=…
/// FIREBASE_PROJECT_ID=…`. Each School app (Parent, Student, Teacher, Driver) has its own app id in
/// the same Firebase project. They are not secrets: they ship inside every app.
class FirebaseSettings {
  const FirebaseSettings({
    required this.apiKey,
    required this.appId,
    required this.senderId,
    required this.projectId,
  });

  static const FirebaseSettings fromBuild = FirebaseSettings(
    apiKey: String.fromEnvironment('FIREBASE_API_KEY'),
    appId: String.fromEnvironment('FIREBASE_APP_ID'),
    senderId: String.fromEnvironment('FIREBASE_MESSAGING_SENDER_ID'),
    projectId: String.fromEnvironment('FIREBASE_PROJECT_ID'),
  );

  final String apiKey;
  final String appId;
  final String senderId;
  final String projectId;

  bool get complete =>
      apiKey.isNotEmpty && appId.isNotEmpty && senderId.isNotEmpty && projectId.isNotEmpty;

  FirebaseOptions get options => FirebaseOptions(
        apiKey: apiKey,
        appId: appId,
        messagingSenderId: senderId,
        projectId: projectId,
      );
}

/// FCM lifecycle: initialize Firebase, register the device token with the API (so the backend
/// can target this device, in the app's language), and route notification taps to in-app
/// destinations.
///
/// No-op safe: if Firebase isn't configured for the build (no settings above and no
/// google-services.json / GoogleService-Info.plist), initialization fails gracefully and every
/// method becomes a no-op, so the app still runs in dev/CI without push credentials.
class PushService {
  PushService._();
  static final PushService instance = PushService._();

  bool _ready = false;
  NotificationsApi? _api;
  String? _token;
  String? _language;
  StreamSubscription<String>? _refresh;

  /// Called when a notification is tapped and carries a `route` in its data payload.
  void Function(String route)? onOpenRoute;

  /// Called when a notification arrives while the app is open (to refresh the messages).
  void Function()? onMessage;

  /// Initialize Firebase + the background handler. Safe to call once at startup.
  Future<void> initFirebase() async {
    try {
      if (Firebase.apps.isEmpty) {
        const settings = FirebaseSettings.fromBuild;
        if (settings.complete) {
          await Firebase.initializeApp(options: settings.options);
        } else {
          await Firebase.initializeApp();
        }
      }
      FirebaseMessaging.onBackgroundMessage(firebaseMessagingBackgroundHandler);
      FirebaseMessaging.onMessage.listen((_) => onMessage?.call());
      _ready = true;
    } catch (_) {
      _ready = false;
    }
  }

  /// Request notification permission and register this device's token for the signed-in user.
  /// [language] (`en`/`ar`) is the app's language: pushes arrive in it.
  /// Best-effort: failures (no Firebase, denied permission, offline) are swallowed.
  Future<void> registerForUser(NotificationsApi api, {String? language}) async {
    _api = api;
    if (language != null) _language = language;
    if (!_ready) return;
    try {
      final messaging = FirebaseMessaging.instance;
      final permission = await messaging.requestPermission();
      if (permission.authorizationStatus == AuthorizationStatus.denied) return;
      final token = await messaging.getToken();
      if (token != null) await _register(token);
      await _refresh?.cancel();
      _refresh = messaging.onTokenRefresh.listen(_register);
    } catch (_) {
      // best-effort
    }
  }

  /// The person switched the app's language: their pushes follow it.
  Future<void> setLanguage(String language) async {
    if (_language == language) return;
    _language = language;
    final token = _token;
    if (token != null) await _register(token);
  }

  /// Sign-out: this phone stops receiving the signed-out person's notifications.
  Future<void> forget() async {
    final api = _api;
    final token = _token;
    await _refresh?.cancel();
    _refresh = null;
    _api = null;
    _token = null;
    if (api != null && token != null) {
      try {
        await api.removeDevice(token);
      } catch (_) {
        // best-effort: offline, or the session already ended (see below)
      }
    }
    await _dropToken();
  }

  /// The session ended without a sign-out call (it expired or was ended elsewhere): the server
  /// can no longer be told, so this phone's push address is thrown away instead. A server-side
  /// send to the old address then fails and the server forgets it.
  Future<void> forgetLocally() async {
    await _refresh?.cancel();
    _refresh = null;
    _api = null;
    _token = null;
    await _dropToken();
  }

  /// Delete this install's push address, so nothing sent to it reaches the phone any more. The
  /// next person who signs in gets a new one.
  Future<void> _dropToken() async {
    if (!_ready) return;
    try {
      await FirebaseMessaging.instance.deleteToken();
    } catch (_) {
      // best-effort
    }
  }

  /// Wire notification-tap deep links (background + terminated launch).
  void wireDeepLinks() {
    if (!_ready) return;
    FirebaseMessaging.onMessageOpenedApp.listen(_handle);
    FirebaseMessaging.instance.getInitialMessage().then((m) {
      if (m != null) _handle(m);
    });
  }

  Future<void> _register(String token) async {
    final api = _api;
    if (api == null) return;
    _token = token;
    try {
      await api.registerDevice(token, _platform(), language: _language);
    } catch (_) {
      // best-effort
    }
  }

  void _handle(RemoteMessage message) {
    final route = message.data['route'];
    if (route is String && route.isNotEmpty) onOpenRoute?.call(route);
  }

  // The School API names platforms in capitals (DevicePlatform: ANDROID, IOS). Until 26 Dec 2026
  // the app sent "android"/"ios", which the API refused, so no phone was ever registered.
  String _platform() => defaultTargetPlatform == TargetPlatform.iOS ? 'IOS' : 'ANDROID';
}
