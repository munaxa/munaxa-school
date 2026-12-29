import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/theme/tokens.dart';
import '../../l10n/strings.dart';
import '../auth/auth_controller.dart';
import '../parent_portal/parent_ui.dart';
import '../parent_portal/parent_you_screen.dart' show parentYouRow;
import '../settings/app_lock_widgets.dart';
import '../settings/you_items.dart';
import 'student_providers.dart';
import 'student_ui.dart';

/// The account button at the top of every Student tab: opens You.
class StudentYouButton extends ConsumerWidget {
  const StudentYouButton({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(stringsProvider);
    return IconButton(
      key: const ValueKey('student-you'),
      icon: const Icon(Icons.account_circle_outlined),
      tooltip: s.t('parent.tab.you'),
      onPressed: () => Navigator.of(
        context,
      ).push(MaterialPageRoute<void>(builder: (_) => const StudentYouScreen())),
    );
  }
}

/// You, in the Student app (like the Work app's You tab): who I am, security (password, how to
/// delete my account, privacy), settings (language, appearance, fingerprint lock), Sign out and the
/// version.
class StudentYouScreen extends ConsumerWidget {
  const StudentYouScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(stringsProvider);
    final theme = Theme.of(context);
    final dash = ref.watch(studentDashboardProvider).valueOrNull;
    final name = (s.lang == 'ar' ? dash?.firstNameAr : dash?.firstNameEn)?.trim() ?? '';

    return Scaffold(
      backgroundColor: studentPageColor(context),
      appBar: AppBar(backgroundColor: studentPageColor(context), scrolledUnderElevation: 0),
      body: ListView(
        padding: EdgeInsets.only(bottom: MediaQuery.paddingOf(context).bottom + AppSpace.xl),
        children: [
          // A large title, as on the other Student tabs.
          Padding(
            padding: const EdgeInsetsDirectional.fromSTEB(
              AppSpace.screen,
              0,
              AppSpace.screen,
              AppSpace.md,
            ),
            child: Semantics(
              header: true,
              child: Text(
                s.t('parent.tab.you'),
                style: theme.textTheme.headlineLarge?.copyWith(fontWeight: FontWeight.w700),
              ),
            ),
          ),
          StudentPanel(
            child: Padding(
              padding: const EdgeInsets.all(AppSpace.lg),
              child: Row(
                children: [
                  ChildAvatar(name: name.isEmpty ? '?' : name, size: 56),
                  const SizedBox(width: AppSpace.md),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          name.isEmpty ? '—' : name,
                          style: theme.textTheme.titleLarge?.copyWith(fontWeight: FontWeight.w600),
                        ),
                        Text(
                          s.t('you.student'),
                          style: theme.textTheme.bodyMedium?.copyWith(
                            color: theme.colorScheme.onSurfaceVariant,
                          ),
                        ),
                      ],
                    ),
                  ),
                ],
              ),
            ),
          ),
          StudentSectionTitle(title: s.t('you.security')),
          StudentPanelRows(
            children: [
              for (final item in youSecurityItems(context, ref)) parentYouRow(context, item),
            ],
          ),
          StudentSectionTitle(title: s.t('you.settings')),
          StudentPanelRows(
            children: [
              for (final item in youSettingsItems(context, ref)) parentYouRow(context, item),
              const AppLockTile(),
            ],
          ),
          const SizedBox(height: AppSpace.xl),
          StudentPanel(
            child: InkWell(
              key: const ValueKey('student-you-sign-out'),
              onTap: () {
                Navigator.of(context).popUntil((route) => route.isFirst);
                ref.read(authControllerProvider.notifier).logout();
              },
              child: Padding(
                padding: const EdgeInsets.all(AppSpace.lg),
                child: Center(
                  child: Text(
                    s.t('common.signOut'),
                    style: theme.textTheme.titleMedium?.copyWith(
                      color: theme.colorScheme.error,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                ),
              ),
            ),
          ),
          const YouVersionLine(),
        ],
      ),
    );
  }
}
