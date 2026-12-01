import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/config/flavor.dart';
import '../../core/push/push_service.dart';
import '../../core/security/app_lock.dart';
import '../../data/auth/auth_api.dart';
import '../../data/auth/munaxa_sign_in.dart';
import '../communication/notifications_providers.dart';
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
    final principal = await _api.me();
    state = AuthAuthenticated(principal, mustChangePassword: pair.mustChangePassword);
    if (!pair.mustChangePassword) _registerPush();
  }

  /// "Sign in with Munaxa" (teacher app): the system browser, then the hand-off. Throws
  /// [MunaxaSignInException] with School's outcome when it does not end in a session.
  Future<void> signInWithMunaxa({required String school}) async {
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
        signIn.startAddress(school: school, verifier: verifier),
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
    await ref.read(tokenStorageProvider).save(access: pair.accessToken, refresh: pair.refreshToken);
    final principal = await _api.me();
    state = AuthAuthenticated(principal, mustChangePassword: pair.mustChangePassword);
    if (!pair.mustChangePassword) _registerPush();
  }

  /// Best-effort FCM device registration for the signed-in user.
  void _registerPush() {
    unawaited(PushService.instance.registerForUser(ref.read(notificationsApiProvider)));
  }

  /// Called after a successful first-login password change to clear the gate.
  void markPasswordChanged() {
    final current = state;
    if (current is AuthAuthenticated) {
      state = AuthAuthenticated(current.principal);
    }
  }

  /// Force the app back to the sign-in screen (e.g. when refresh fails). No network call.
  void forceUnauthenticated() {
    state = const AuthUnauthenticated();
  }

  Future<void> logout() async {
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
    state = const AuthUnauthenticated();
    // The next person to sign in on this phone starts without the lock (they turn it on themselves).
    unawaited(ref.read(appLockProvider.notifier).clear());
  }
}

final authControllerProvider = NotifierProvider<AuthController, AuthStatus>(AuthController.new);
