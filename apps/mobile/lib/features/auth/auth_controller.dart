import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/config/flavor.dart';
import '../../core/push/push_service.dart';
import '../../core/security/app_lock.dart';
import '../../data/auth/auth_api.dart';
import '../../data/auth/munaxa_sign_in.dart';
import '../communication/notifications_providers.dart';
import '../driver/driver_trip_controller.dart';
import '../settings/locale_controller.dart';
import 'auth_providers.dart';

/// Authentication status for the app.
sealed class AuthStatus {
  const AuthStatus();
}

class AuthUnknown extends AuthStatus {
  const AuthUnknown();
}

class AuthUnauthenticated extends AuthStatus {
  const AuthUnauthenticated();
}

class AuthAuthenticated extends AuthStatus {
  const AuthAuthenticated(this.principal, {this.mustChangePassword = false});

  final Principal principal;
  final bool mustChangePassword;
}

/// Drives login/logout and exposes the current authentication status.
class AuthController extends Notifier<AuthStatus> {
  @override
  AuthStatus build() => const AuthUnknown();

  AuthApi get _api => ref.read(authApiProvider);

  /// The name and school of this session's School password sign-in, kept in memory only (never the
  /// password), so [passwordChanged] can sign in again with the new password.
  ({String identifier, String? tenantSlug})? _passwordSignIn;

  /// Restore a session from secure storage on startup (call from a splash screen).
  Future<void> restore() async {
    final storage = ref.read(tokenStorageProvider);
    final access = await storage.readAccess();
    if (access == null) {
      state = const AuthUnauthenticated();
      // No session on this phone: a fingerprint or face lock from an earlier one goes too.
      unawaited(ref.read(appLockProvider.notifier).clear());
      return;
    }
    try {
      final principal = await _api.me();
      state = AuthAuthenticated(principal);
      _registerPush();
    } catch (_) {
      await storage.clear();
      state = const AuthUnauthenticated();
      unawaited(ref.read(appLockProvider.notifier).clear());
      unawaited(PushService.instance.forgetLocally());
    }
  }

  Future<void> login({
    required String identifier,
    required String password,
    String? tenantSlug,
  }) async {
    final pair = await _api.login(
      identifier: identifier,
      password: password,
      tenantSlug: tenantSlug,
    );
    await ref.read(tokenStorageProvider).save(access: pair.accessToken, refresh: pair.refreshToken);
    _passwordSignIn = (identifier: identifier, tenantSlug: tenantSlug);
    final principal = await _api.me();
    state = AuthAuthenticated(principal, mustChangePassword: pair.mustChangePassword);
    if (!pair.mustChangePassword) _registerPush();
  }

  /// "Sign in with Munaxa" in the system browser, then the hand-off: Microsoft or Google, setting
  /// two-step up, or the staff apps of a build with no sign-in screen of their own. [school] may be
  /// empty where School needs no school code. Throws [MunaxaSignInException] with School's outcome
  /// when it does not end in a session.
  Future<void> signInWithMunaxa({String school = '', String? loginHint, String? language}) async {
    final returnTo = AppConfig.instance.munaxaSignInReturn;
    if (returnTo == null) throw const MunaxaSignInException('unavailable');
    final signIn = MunaxaSignIn(
      apiBaseUrl: AppConfig.instance.apiBaseUrl,
      returnAddress: Uri.parse(returnTo),
    );
    final verifier = MunaxaSignIn.newVerifier();
    final String returned;
    try {
      returned = await ref.read(browserSignInProvider)(
        signIn.startAddress(
          school: school,
          verifier: verifier,
          loginHint: loginHint,
          language: language,
        ),
        signIn.returnAddress,
      );
    } catch (_) {
      // Closed or cancelled by the person.
      throw const MunaxaSignInException('cancelled');
    }
    final answer = signIn.readReturn(returned);
    final handoff = answer.handoff;
    if (handoff == null) throw MunaxaSignInException(answer.error ?? 'failed');
    final pair = await _api.appSession(handoff: handoff, verifier: verifier);
    await acceptSession(pair);
  }

  /// A School token pair from either Munaxa sign-in (the app's own screen or the browser): stored in
  /// the keystore, then the person's School identity is read and the app opens.
  Future<void> acceptSession(TokenPair pair) async {
    await ref.read(tokenStorageProvider).save(access: pair.accessToken, refresh: pair.refreshToken);
    _passwordSignIn = null;
    final principal = await _api.me();
    state = AuthAuthenticated(principal, mustChangePassword: pair.mustChangePassword);
    if (!pair.mustChangePassword) _registerPush();
  }

  /// Best-effort FCM device registration for the signed-in user.
  void _registerPush() {
    unawaited(
      PushService.instance.registerForUser(
        ref.read(notificationsApiProvider),
        language: ref.read(localeProvider).languageCode,
      ),
    );
  }

  /// Called after School accepted a password change. School ends every session of the account on a
  /// change, and the access token this phone holds keeps the "must change password" mark of a first
  /// sign-in, so School would refuse every screen with it. The app signs in again with the new
  /// password (same name and school as this session's sign-in). Without those, or if that sign-in
  /// fails, the session is ended here and the person signs in again on the sign-in screen.
  Future<void> passwordChanged(String newPassword) async {
    final signIn = _passwordSignIn;
    if (signIn != null) {
      try {
        await login(
          identifier: signIn.identifier,
          password: newPassword,
          tenantSlug: signIn.tenantSlug,
        );
        return;
      } catch (_) {
        // Falls through to a fresh sign-in.
      }
    }
    await _endLocalSession();
  }

  /// Forgets this phone's session without calling School (School already ended it).
  Future<void> _endLocalSession() async {
    await _stopDriverTrip(endOnServer: false);
    unawaited(PushService.instance.forgetLocally());
    await ref.read(tokenStorageProvider).clear();
    _passwordSignIn = null;
    state = const AuthUnauthenticated();
  }

  /// Force the app back to the sign-in screen (e.g. when refresh fails). No network call.
  void forceUnauthenticated() {
    // The session is gone: the driver's phone stops sharing at once (it can no longer upload, and
    // must never upload with the next person's session). The server ends the trip after 20 idle
    // minutes.
    unawaited(_stopDriverTrip(endOnServer: false));
    // Nor does it keep getting the signed-out person's notifications (security review L-1).
    unawaited(PushService.instance.forgetLocally());
    state = const AuthUnauthenticated();
  }

  /// A bus trip never outlives the session that started it (security review M-1): end it on the
  /// server while the session still works, then stop GPS, the timer and the notification.
  Future<void> _stopDriverTrip({required bool endOnServer}) async {
    if (!ref.exists(driverTripProvider)) return;
    if (endOnServer && ref.read(driverTripProvider).onTrip) {
      try {
        await ref.read(driverTripProvider.notifier).end().timeout(const Duration(seconds: 8));
      } catch (_) {
        // No signal: the server ends it by itself after 20 minutes without positions.
      }
    }
    ref.invalidate(driverTripProvider); // its onDispose stops sharing and drops waiting positions
    ref.invalidate(driverHomeProvider);
  }

  Future<void> logout() async {
    await _stopDriverTrip(endOnServer: true);
    // While still signed in: this phone stops getting their notifications.
    await PushService.instance.forget();
    final storage = ref.read(tokenStorageProvider);
    final refresh = await storage.readRefresh();
    if (refresh != null) {
      try {
        await _api.logout(refresh);
      } catch (_) {
        // best-effort
      }
    }
    await storage.clear();
    _passwordSignIn = null;
    state = const AuthUnauthenticated();
    // The next person to sign in on this phone starts without the lock (they turn it on themselves).
    unawaited(ref.read(appLockProvider.notifier).clear());
  }
}

final authControllerProvider = NotifierProvider<AuthController, AuthStatus>(AuthController.new);
