import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/security/app_lock.dart';
import '../../l10n/strings.dart';
import '../auth/auth_controller.dart';
import '../auth/staff_sign_in_controller.dart';
import 'two_step_screen.dart';

/// Puts the lock screen over the whole app while the app lock is closed, and keeps the lock's
/// clock: leaving the app starts it, coming back after five minutes closes the lock.
class AppLockGate extends ConsumerStatefulWidget {
  const AppLockGate({super.key, required this.child});

  final Widget child;

  @override
  ConsumerState<AppLockGate> createState() => _AppLockGateState();
}

class _AppLockGateState extends ConsumerState<AppLockGate> with WidgetsBindingObserver {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    final lock = ref.read(appLockProvider.notifier);
    switch (state) {
      case AppLifecycleState.paused:
      case AppLifecycleState.hidden:
        lock.wentToBackground();
      case AppLifecycleState.resumed:
        lock.cameBack();
      case AppLifecycleState.inactive:
      case AppLifecycleState.detached:
        break;
    }
  }

  @override
  Widget build(BuildContext context) {
    ref.listen(appLockProvider.select((l) => l.enabled), (_, on) => SecureScreen.set(on));
    final lock = ref.watch(appLockProvider);
    final signedIn = ref.watch(authControllerProvider) is AuthAuthenticated;
    final covered = signedIn && (!lock.ready || lock.locked);
    return Stack(
      children: [
        // Offstage keeps the app's state (a running trip, a half-written message) under the lock,
        // and keeps it out of accessibility and hit testing while covered.
        Offstage(
          offstage: covered,
          child: TickerMode(enabled: !covered, child: widget.child),
        ),
        if (covered) Positioned.fill(child: LockScreen(waiting: !lock.ready)),
      ],
    );
  }
}

/// "Welcome back": open with the fingerprint or face, or sign in again instead.
class LockScreen extends ConsumerStatefulWidget {
  const LockScreen({super.key, this.waiting = false});

  /// The saved switch is still being read: show the screen without a button yet.
  final bool waiting;

  @override
  ConsumerState<LockScreen> createState() => _LockScreenState();
}

class _LockScreenState extends ConsumerState<LockScreen> {
  bool _failed = false;
  bool _asked = false;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    // Ask once by itself when the screen appears, like a banking app; then it waits for the button.
    if (!_asked && !widget.waiting) {
      _asked = true;
      WidgetsBinding.instance.addPostFrameCallback((_) => _unlock());
    }
  }

  @override
  void didUpdateWidget(LockScreen oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.waiting && !widget.waiting && !_asked) {
      _asked = true;
      WidgetsBinding.instance.addPostFrameCallback((_) => _unlock());
    }
  }

  Future<void> _unlock() async {
    if (!mounted) return;
    final s = ref.read(stringsProvider);
    final ok = await ref.read(appLockProvider.notifier).unlock(s.t('lock.reason'));
    if (mounted && !ok) setState(() => _failed = true);
  }

  Future<void> _signInAgain() async {
    await ref.read(authControllerProvider.notifier).logout();
  }

  @override
  Widget build(BuildContext context) {
    final s = ref.watch(stringsProvider);
    final theme = Theme.of(context);
    final scheme = theme.colorScheme;
    return Material(
      color: scheme.surface,
      child: SafeArea(
        child: Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 420),
            child: Padding(
              padding: const EdgeInsets.all(32),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Container(
                    width: 88,
                    height: 88,
                    decoration: BoxDecoration(
                      color: scheme.primaryContainer,
                      shape: BoxShape.circle,
                    ),
                    child: Icon(Icons.fingerprint, size: 48, color: scheme.onPrimaryContainer),
                  ),
                  const SizedBox(height: 24),
                  Text(
                    s.t('lock.title'),
                    style: theme.textTheme.headlineSmall?.copyWith(fontWeight: FontWeight.w600),
                    textAlign: TextAlign.center,
                  ),
                  const SizedBox(height: 8),
                  Text(
                    s.t('lock.body'),
                    style: theme.textTheme.bodyMedium?.copyWith(color: scheme.onSurfaceVariant),
                    textAlign: TextAlign.center,
                  ),
                  if (_failed) ...[
                    const SizedBox(height: 16),
                    Text(
                      s.t('lock.failed'),
                      style: theme.textTheme.bodyMedium?.copyWith(color: scheme.error),
                      textAlign: TextAlign.center,
                    ),
                  ],
                  const SizedBox(height: 32),
                  if (!widget.waiting) ...[
                    SizedBox(
                      width: double.infinity,
                      child: FilledButton.icon(
                        onPressed: _unlock,
                        icon: const Icon(Icons.fingerprint),
                        label: Text(s.t('lock.use')),
                        style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(52)),
                      ),
                    ),
                    const SizedBox(height: 12),
                    TextButton(onPressed: _signInAgain, child: Text(s.t('lock.signInInstead'))),
                  ] else
                    const SizedBox(
                      height: 24,
                      width: 24,
                      child: CircularProgressIndicator(strokeWidth: 2),
                    ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// The settings switch: "Sign in with my fingerprint or face". Hidden on a phone without one.
class AppLockTile extends ConsumerStatefulWidget {
  const AppLockTile({super.key});

  @override
  ConsumerState<AppLockTile> createState() => _AppLockTileState();
}

class _AppLockTileState extends ConsumerState<AppLockTile> {
  late final Future<bool> _available = ref.read(appLockProvider.notifier).available();
  bool _busy = false;

  Future<void> _set(bool on) async {
    final s = ref.read(stringsProvider);
    final messenger = ScaffoldMessenger.maybeOf(context);
    setState(() => _busy = true);
    final ok = await ref.read(appLockProvider.notifier).setEnabled(on, s.t('lock.enableReason'));
    if (!mounted) return;
    setState(() => _busy = false);
    messenger?.showSnackBar(
      SnackBar(
        content: Text(s.t(ok ? (on ? 'lock.turnedOn' : 'lock.turnedOff') : 'lock.notTurnedOn')),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final s = ref.watch(stringsProvider);
    final enabled = ref.watch(appLockProvider.select((l) => l.enabled));
    return FutureBuilder<bool>(
      future: _available,
      builder: (context, snapshot) {
        if (snapshot.data != true && !enabled) return const SizedBox.shrink();
        return SwitchListTile(
          secondary: const Icon(Icons.fingerprint),
          title: Text(s.t('lock.setting')),
          subtitle: Text(s.t('lock.settingHelp')),
          value: enabled,
          onChanged: _busy ? null : _set,
        );
      },
    );
  }
}

/// The account button in the app bar: the fingerprint or face switch, and sign out.
class AccountMenuButton extends ConsumerWidget {
  const AccountMenuButton({super.key, this.allowSignOut = true});

  /// False while the driver is on a trip: signing out would stop sharing the bus by accident.
  final bool allowSignOut;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(stringsProvider);
    return IconButton(
      icon: const Icon(Icons.account_circle_outlined),
      tooltip: s.t('account.menu'),
      onPressed: () => showModalBottomSheet<void>(
        context: context,
        showDragHandle: true,
        builder: (sheetContext) => SafeArea(
          child: Padding(
            padding: const EdgeInsets.only(bottom: 16),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                const AppLockTile(),
                // Staff apps only: Munaxa's own two-step settings (Identity ADR-0014).
                if (ref.read(identityFormProvider) != null)
                  ListTile(
                    leading: const Icon(Icons.key_outlined),
                    title: Text(s.t('twoStep.title')),
                    onTap: () {
                      Navigator.of(sheetContext).pop();
                      Navigator.of(
                        context,
                      ).push(MaterialPageRoute<void>(builder: (_) => const TwoStepScreen()));
                    },
                  ),
                if (allowSignOut)
                  ListTile(
                    leading: const Icon(Icons.logout),
                    title: Text(s.t('common.signOut')),
                    onTap: () {
                      Navigator.of(sheetContext).pop();
                      ref.read(authControllerProvider.notifier).logout();
                    },
                  ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
