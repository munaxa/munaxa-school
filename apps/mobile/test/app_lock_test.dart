import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:munaxa_mobile/core/security/app_lock.dart';
import 'package:munaxa_mobile/data/auth/auth_api.dart';
import 'package:munaxa_mobile/features/auth/auth_controller.dart';
import 'package:munaxa_mobile/features/settings/app_lock_widgets.dart';

class _FakeLock implements DeviceLock {
  bool hasBiometrics = true;
  bool matches = true;
  int asked = 0;

  @override
  Future<bool> available() async => hasBiometrics;

  @override
  Future<bool> unlock(String reason) async {
    asked++;
    return matches;
  }
}

class _MemoryPreference implements LockPreference {
  _MemoryPreference([this.on = false]);
  bool on;

  @override
  Future<bool> read() async => on;

  @override
  Future<void> write(bool value) async => on = value;
}

/// Signed in without touching storage or the network; logout only flips the state (and, like
/// the real controller, clears the lock).
class _SignedIn extends AuthController {
  @override
  AuthStatus build() => const AuthAuthenticated(
    Principal(userId: 'u1', tenantId: 't1', isPlatform: false, roles: ['Parent'], permissions: []),
  );

  @override
  Future<void> logout() async {
    await ref.read(appLockProvider.notifier).clear();
    state = const AuthUnauthenticated();
  }
}

ProviderContainer _container(_FakeLock lock, _MemoryPreference pref) => ProviderContainer(
  overrides: [
    deviceLockProvider.overrideWithValue(lock),
    lockPreferenceProvider.overrideWithValue(pref),
  ],
);

Future<void> _settle() => Future<void>.delayed(const Duration(milliseconds: 10));

void main() {
  group('AppLockController', () {
    test('is off by default and turns on only after one successful check', () async {
      final lock = _FakeLock();
      final pref = _MemoryPreference();
      final c = _container(lock, pref);
      addTearDown(c.dispose);
      c.read(appLockProvider);
      await _settle();
      expect(c.read(appLockProvider).ready, isTrue);
      expect(c.read(appLockProvider).enabled, isFalse);

      lock.matches = false;
      expect(await c.read(appLockProvider.notifier).setEnabled(true, 'r'), isFalse);
      expect(pref.on, isFalse);

      lock.matches = true;
      expect(await c.read(appLockProvider.notifier).setEnabled(true, 'r'), isTrue);
      expect(pref.on, isTrue);
      expect(c.read(appLockProvider).locked, isFalse, reason: 'just checked: not locked again');
    });

    test('cannot be turned on without a fingerprint or face on the phone', () async {
      final lock = _FakeLock()..hasBiometrics = false;
      final pref = _MemoryPreference();
      final c = _container(lock, pref);
      addTearDown(c.dispose);
      expect(await c.read(appLockProvider.notifier).setEnabled(true, 'r'), isFalse);
      expect(lock.asked, 0);
      expect(pref.on, isFalse);
    });

    test('starts locked when on, and opens only with a match', () async {
      final lock = _FakeLock()..matches = false;
      final c = _container(lock, _MemoryPreference(true));
      addTearDown(c.dispose);
      c.read(appLockProvider);
      await _settle();
      expect(c.read(appLockProvider).locked, isTrue);
      expect(await c.read(appLockProvider.notifier).unlock('r'), isFalse);
      expect(c.read(appLockProvider).locked, isTrue);
      lock.matches = true;
      expect(await c.read(appLockProvider.notifier).unlock('r'), isTrue);
      expect(c.read(appLockProvider).locked, isFalse);
    });

    test('locks again after five minutes away, not after a short switch', () async {
      final c = _container(_FakeLock(), _MemoryPreference(true));
      addTearDown(c.dispose);
      c.read(appLockProvider);
      await _settle();
      final lock = c.read(appLockProvider.notifier);
      await lock.unlock('r');

      lock.wentToBackground();
      lock.cameBack(now: DateTime.now().add(const Duration(minutes: 1)));
      expect(c.read(appLockProvider).locked, isFalse);

      lock.wentToBackground();
      lock.cameBack(now: DateTime.now().add(AppLockController.lockAfter));
      expect(c.read(appLockProvider).locked, isTrue);
    });

    test('never locks when off', () async {
      final c = _container(_FakeLock(), _MemoryPreference());
      addTearDown(c.dispose);
      c.read(appLockProvider);
      await _settle();
      final lock = c.read(appLockProvider.notifier);
      lock.wentToBackground();
      lock.cameBack(now: DateTime.now().add(const Duration(hours: 1)));
      expect(c.read(appLockProvider).locked, isFalse);
    });

    test('clearing turns it off for the next person', () async {
      final pref = _MemoryPreference(true);
      final c = _container(_FakeLock(), pref);
      addTearDown(c.dispose);
      c.read(appLockProvider);
      await _settle();
      await c.read(appLockProvider.notifier).clear();
      expect(pref.on, isFalse);
      expect(c.read(appLockProvider).enabled, isFalse);
      expect(c.read(appLockProvider).locked, isFalse);
    });
  });

  group('Lock screen', () {
    Widget app(_FakeLock lock, _MemoryPreference pref) => ProviderScope(
      overrides: [
        deviceLockProvider.overrideWithValue(lock),
        lockPreferenceProvider.overrideWithValue(pref),
        authControllerProvider.overrideWith(_SignedIn.new),
      ],
      child: MaterialApp(
        builder: (context, child) => AppLockGate(child: child!),
        home: const Scaffold(body: Text('Secret school data')),
      ),
    );

    testWidgets('covers the app and asks by itself when the lock is on', (tester) async {
      final lock = _FakeLock()..matches = false;
      await tester.pumpWidget(app(lock, _MemoryPreference(true)));
      await tester.pumpAndSettle();

      expect(find.text('Welcome back'), findsOneWidget);
      expect(find.text('Secret school data'), findsNothing);
      expect(lock.asked, 1, reason: 'asks once when it appears');
      expect(find.textContaining('That did not work'), findsOneWidget);

      lock.matches = true;
      await tester.tap(find.text('Use fingerprint or face'));
      await tester.pumpAndSettle();
      expect(find.text('Welcome back'), findsNothing);
      expect(find.text('Secret school data'), findsOneWidget);
    });

    testWidgets('"Sign in with my password instead" signs out and turns the lock off', (
      tester,
    ) async {
      final lock = _FakeLock()..matches = false;
      final pref = _MemoryPreference(true);
      await tester.pumpWidget(app(lock, pref));
      await tester.pumpAndSettle();

      await tester.tap(find.text('Sign in with my password instead'));
      await tester.pumpAndSettle();
      expect(find.text('Welcome back'), findsNothing);
      expect(pref.on, isFalse);
    });

    testWidgets('shows the app straight away when the lock is off', (tester) async {
      final lock = _FakeLock();
      await tester.pumpWidget(app(lock, _MemoryPreference()));
      await tester.pumpAndSettle();
      expect(find.text('Secret school data'), findsOneWidget);
      expect(lock.asked, 0);
    });

    testWidgets('the settings switch turns it on after a check', (tester) async {
      final lock = _FakeLock();
      final pref = _MemoryPreference();
      await tester.pumpWidget(
        ProviderScope(
          overrides: [
            deviceLockProvider.overrideWithValue(lock),
            lockPreferenceProvider.overrideWithValue(pref),
          ],
          child: const MaterialApp(home: Scaffold(body: AppLockTile())),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.text('Sign in with my fingerprint or face'), findsOneWidget);
      await tester.tap(find.byType(Switch));
      await tester.pumpAndSettle();
      expect(lock.asked, 1);
      expect(pref.on, isTrue);
      expect(find.text('Fingerprint or face sign-in is on.'), findsOneWidget);
    });

    testWidgets('the switch is hidden on a phone without fingerprint or face', (tester) async {
      await tester.pumpWidget(
        ProviderScope(
          overrides: [
            deviceLockProvider.overrideWithValue(_FakeLock()..hasBiometrics = false),
            lockPreferenceProvider.overrideWithValue(_MemoryPreference()),
          ],
          child: const MaterialApp(home: Scaffold(body: AppLockTile())),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.byType(Switch), findsNothing);
    });
  });
}
