import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../core/config/flavor.dart';
import '../../core/theme/appearance_controller.dart';
import '../../l10n/strings.dart';
import '../auth/staff_sign_in_controller.dart';
import 'family_password_screen.dart';
import 'locale_controller.dart';
import 'staff_password_screen.dart';
import 'two_step_screen.dart';

/// The You tab's shared rows for all four School apps (Parent, Student, Teacher, Driver), as in the
/// Work app's You tab: Security (password, two-step, passkeys, how to delete my account, privacy
/// policy) and Settings (language, appearance). Each app draws them with its own row widget, so
/// every app keeps its own look.

/// The app's version, from the build (`--dart-define=MUNAXA_APP_VERSION=1.0.N`).
const appVersion = String.fromEnvironment('MUNAXA_APP_VERSION', defaultValue: '1.0.0');

/// How to ask for an account to be deleted (Google Play account deletion rule). The school owns
/// the account, so the app only opens this page; an Arabic reader lands on its Arabic section.
Uri deleteAccountPage(String language) =>
    Uri.parse('https://www.munaxa.com/delete-account${language == 'ar' ? '#arabic' : ''}');

/// What the School apps collect and why (Google Play User Data policy, App Store 5.1.1(i)).
/// Munaxa's general privacy page for now: the School apps' own page (/privacy/school-app,
/// munaxa PR 298) waits for a lawyer's check. Switch to it once it is live.
Uri privacyPolicyPage(String language) => Uri.parse('https://www.munaxa.com/privacy');

/// Munaxa's passkeys page, in the browser, in School's colours (Identity ADR-0018). Null when this
/// app does not sign in with Munaxa.
Uri? passkeysPage(String language) {
  final config = AppConfig.maybeInstance;
  final identity = config?.identityUrl;
  if (config == null || identity == null || !config.signsInWithMunaxa) return null;
  return Uri.parse(
    identity,
  ).replace(path: '/api/auth/passkeys', queryParameters: {'lang': language, 'product': 'school'});
}

/// One row of the You tab.
class YouItem {
  const YouItem({
    required this.key,
    required this.icon,
    required this.color,
    required this.title,
    required this.onTap,
    this.detail,
    this.value,
    this.external = false,
  });

  final Key key;
  final IconData icon;
  final Color color;
  final String title;
  final String? detail;

  /// The current choice, shown at the row's end (Language: English).
  final String? value;

  /// Opens in the browser: the row ends with an "opens outside" arrow.
  final bool external;
  final VoidCallback onTap;
}

Future<void> _open(BuildContext context, Uri uri, String failed) async {
  final messenger = ScaffoldMessenger.maybeOf(context);
  final opened = await launchUrl(uri, mode: LaunchMode.externalApplication);
  if (!opened) messenger?.showSnackBar(SnackBar(content: Text(failed)));
}

void _push(BuildContext context, Widget screen) =>
    Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => screen));

/// Security: change password, two-step and passkeys (staff, Munaxa sign-in), how to delete my
/// account, and the privacy policy.
List<YouItem> youSecurityItems(BuildContext context, WidgetRef ref) {
  final s = ref.watch(stringsProvider);
  final staff = ref.watch(identityFormProvider) != null;
  final passkeys = passkeysPage(s.lang);
  return [
    YouItem(
      key: const ValueKey('you-password'),
      icon: Icons.password_rounded,
      color: const Color(0xFF5E5CE6),
      title: s.t('you.changePassword'),
      detail: staff ? s.t('you.changePasswordMunaxa') : null,
      onTap: () =>
          _push(context, staff ? const StaffPasswordScreen() : const FamilyPasswordScreen()),
    ),
    if (staff)
      YouItem(
        key: const ValueKey('you-two-step'),
        icon: Icons.key_rounded,
        color: const Color(0xFF248A3D),
        title: s.t('twoStep.title'),
        onTap: () => _push(context, const TwoStepScreen()),
      ),
    if (passkeys != null)
      YouItem(
        key: const ValueKey('you-passkeys'),
        icon: Icons.fingerprint_rounded,
        color: const Color(0xFF0A7D8C),
        title: s.t('you.passkeys'),
        detail: s.t('you.passkeysHint'),
        external: true,
        onTap: () => _open(context, passkeys, s.t('you.openFailed')),
      ),
    YouItem(
      key: const ValueKey('you-delete-account'),
      icon: Icons.person_remove_outlined,
      color: const Color(0xFFD70015),
      title: s.t('you.deleteAccount'),
      detail: s.t('you.deleteAccountHint'),
      external: true,
      onTap: () => _open(context, deleteAccountPage(s.lang), s.t('you.openFailed')),
    ),
    YouItem(
      key: const ValueKey('you-privacy'),
      icon: Icons.privacy_tip_outlined,
      color: const Color(0xFF6E6E73),
      title: s.t('you.privacyPolicy'),
      detail: s.t('you.privacyPolicyHint'),
      external: true,
      onTap: () => _open(context, privacyPolicyPage(s.lang), s.t('you.openFailed')),
    ),
  ];
}

/// Settings: language and appearance. The fingerprint lock is [AppLockTile], drawn after these.
List<YouItem> youSettingsItems(BuildContext context, WidgetRef ref) {
  final s = ref.watch(stringsProvider);
  final mode = ref.watch(appearanceProvider);
  return [
    YouItem(
      key: const ValueKey('you-language'),
      icon: Icons.language_rounded,
      color: const Color(0xFF0062CE),
      title: s.t('you.language'),
      // Each language in its own words, as the Work app shows them.
      value: s.lang == 'ar' ? 'العربية' : 'English',
      onTap: () => _choose<String>(
        context,
        title: s.t('you.language'),
        current: s.lang,
        choices: const [('en', 'English'), ('ar', 'العربية')],
        onPick: (code) => ref.read(localeProvider.notifier).set(code),
      ),
    ),
    YouItem(
      key: const ValueKey('you-appearance'),
      icon: Icons.dark_mode_rounded,
      color: const Color(0xFF3A3A3C),
      title: s.t('you.appearance'),
      value: _modeName(s, mode),
      onTap: () => _choose<ThemeMode>(
        context,
        title: s.t('you.appearance'),
        current: mode,
        choices: [
          for (final m in const [ThemeMode.light, ThemeMode.dark, ThemeMode.system])
            (m, _modeName(s, m)),
        ],
        onPick: (m) => ref.read(appearanceProvider.notifier).set(m),
      ),
    ),
  ];
}

String _modeName(AppStrings s, ThemeMode mode) => switch (mode) {
  ThemeMode.light => s.t('you.appearanceLight'),
  ThemeMode.dark => s.t('you.appearanceDark'),
  ThemeMode.system => s.t('you.appearanceSystem'),
};

/// A short sheet with the choices and a tick on the current one.
Future<void> _choose<T>(
  BuildContext context, {
  required String title,
  required T current,
  required List<(T, String)> choices,
  required void Function(T value) onPick,
}) => showModalBottomSheet<void>(
  context: context,
  showDragHandle: true,
  builder: (sheet) => SafeArea(
    child: Padding(
      padding: const EdgeInsets.only(bottom: 12),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(24, 0, 24, 8),
            child: Text(title, style: Theme.of(sheet).textTheme.titleMedium),
          ),
          for (final (value, label) in choices)
            ListTile(
              key: ValueKey('you-choice-$value'),
              title: Text(label),
              trailing: value == current
                  ? Icon(Icons.check_rounded, color: Theme.of(sheet).colorScheme.primary)
                  : null,
              onTap: () {
                Navigator.of(sheet).pop();
                onPick(value);
              },
            ),
        ],
      ),
    ),
  ),
);

/// The small line at the bottom of the You tab: the app's version.
class YouVersionLine extends ConsumerWidget {
  const YouVersionLine({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(stringsProvider);
    final theme = Theme.of(context);
    return Padding(
      padding: const EdgeInsets.only(top: 16, bottom: 8),
      child: Center(
        child: Text(
          s.f('you.version', {'v': appVersion}),
          style: theme.textTheme.bodySmall?.copyWith(color: theme.colorScheme.onSurfaceVariant),
        ),
      ),
    );
  }
}

/// The row end for a [YouItem]: its value, or the "opens outside" arrow.
Widget? youTrailing(BuildContext context, YouItem item) {
  final muted = Theme.of(context).colorScheme.onSurfaceVariant;
  if (item.value != null) {
    return Text(item.value!, style: Theme.of(context).textTheme.bodyLarge?.copyWith(color: muted));
  }
  if (item.external) return Icon(Icons.open_in_new_rounded, size: 18, color: muted);
  return null;
}
