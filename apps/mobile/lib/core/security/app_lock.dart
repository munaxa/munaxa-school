import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:local_auth/local_auth.dart';

/// The phone's own fingerprint or face check. Replaceable in tests.
abstract class DeviceLock {
  /// Whether this phone has a fingerprint or face set up that the app can ask for.
  Future<bool> available();

  /// Asks for the fingerprint or face; true when it matched.
  Future<bool> unlock(String reason);
}

class LocalAuthLock implements DeviceLock {
  final LocalAuthentication _auth = LocalAuthentication();

  @override
  Future<bool> available() async {
    try {
      return await _auth.isDeviceSupported() && await _auth.canCheckBiometrics;
    } on Object {
      return false;
    }
  }

  @override
  Future<bool> unlock(String reason) async {
    try {
      // Fingerprint or face only, never the phone's PIN: the same rule as the Munaxa Work app.
      return await _auth.authenticate(
        localizedReason: reason,
        biometricOnly: true,
        persistAcrossBackgrounding: true,
      );
    } on Object {
      return false;
    }
  }
}

/// Where the "on" switch is kept. Replaceable in tests.
abstract class LockPreference {
  Future<bool> read();
  Future<void> write(bool on);
}

class SecureLockPreference implements LockPreference {
  static const _key = 'munaxa.app-lock';
  static const FlutterSecureStorage _storage = FlutterSecureStorage();

  @override
  Future<bool> read() async {
    try {
      return await _storage.read(key: _key) == 'on';
    } on Object {
      // Fail closed (security review L-2): if the switch cannot be read, ask. The worst case is
      // one extra sign-in, never an open app.
      return true;
    }
  }

  @override
  Future<void> write(bool on) async {
    try {
      on ? await _storage.write(key: _key, value: 'on') : await _storage.delete(key: _key);
    } on Object {
      // Best effort: the switch then reads as off, which only asks for less.
    }
  }
}

final deviceLockProvider = Provider<DeviceLock>((_) => LocalAuthLock());
final lockPreferenceProvider = Provider<LockPreference>((_) => SecureLockPreference());

/// The app lock on this phone.
///
/// [ready] is false until the saved switch has been read, so the app never shows a screen it
/// should have locked. When [enabled], the app is [locked] at launch and after [lockAfter] in the
/// background; only the fingerprint or face check opens it, or signing in again.
class AppLockState {
  const AppLockState({this.ready = false, this.enabled = false, this.locked = false});

  final bool ready;
  final bool enabled;
  final bool locked;

  AppLockState copyWith({bool? ready, bool? enabled, bool? locked}) => AppLockState(
    ready: ready ?? this.ready,
    enabled: enabled ?? this.enabled,
    locked: locked ?? this.locked,
  );
}

class AppLockController extends Notifier<AppLockState> {
  /// After this long in the background, an app with the lock on asks again.
  static const lockAfter = Duration(minutes: 5);

  DateTime? _backgroundSince;
  bool _asking = false;

  @override
  AppLockState build() {
    _load();
    return const AppLockState();
  }

  Future<void> _load() async {
    final on = await ref.read(lockPreferenceProvider).read();
    state = AppLockState(ready: true, enabled: on, locked: on);
  }

  /// Whether the phone can do it at all (to show or hide the switch).
  Future<bool> available() => ref.read(deviceLockProvider).available();

  /// Turns the lock on only after the person has passed the check once, so a phone without a
  /// working fingerprint or face can never lock them out. Turning it off needs no check.
  Future<bool> setEnabled(bool on, String reason) async {
    if (on) {
      final lock = ref.read(deviceLockProvider);
      if (!await lock.available()) return false;
      if (!await _ask(reason)) return false;
    }
    await ref.read(lockPreferenceProvider).write(on);
    state = state.copyWith(enabled: on, locked: false);
    return true;
  }

  /// The lock screen's button. Nothing happens on a failed or cancelled check.
  Future<bool> unlock(String reason) async {
    if (!state.locked) return true;
    final ok = await _ask(reason);
    if (ok) state = state.copyWith(locked: false);
    return ok;
  }

  Future<bool> _ask(String reason) async {
    if (_asking) return false; // one system prompt at a time
    _asking = true;
    try {
      return await ref.read(deviceLockProvider).unlock(reason);
    } finally {
      _asking = false;
    }
  }

  void wentToBackground() {
    // The system prompt itself sends the app to the background briefly: not a real leave.
    if (_asking) return;
    _backgroundSince ??= DateTime.now();
  }

  void cameBack({DateTime? now}) {
    final since = _backgroundSince;
    _backgroundSince = null;
    if (state.enabled && since != null && (now ?? DateTime.now()).difference(since) >= lockAfter) {
      state = state.copyWith(locked: true);
    }
  }

  /// Signing out (or signing in as someone else) leaves no lock behind for the next person.
  Future<void> clear() async {
    _backgroundSince = null;
    state = const AppLockState(ready: true);
    await ref.read(lockPreferenceProvider).write(false);
  }
}

final appLockProvider = NotifierProvider<AppLockController, AppLockState>(AppLockController.new);

/// Keeps the app's screens out of screenshots and the recent-apps preview while the lock is on
/// (Android FLAG_SECURE, MainActivity.kt; security review L-3). No-op where unsupported.
class SecureScreen {
  static const _channel = MethodChannel('munaxa/secure_screen');

  static Future<void> set(bool on) async {
    try {
      await _channel.invokeMethod<void>('secure', on);
    } on Object {
      // iOS and tests: nothing to do.
    }
  }
}
