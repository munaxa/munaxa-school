import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../l10n/strings.dart';
import '../auth/auth_controller.dart';
import '../auth/staff_sign_in_controller.dart';
import '../settings/app_lock_widgets.dart';
import '../settings/two_step_screen.dart';
import 'teacher_providers.dart';

/// Teacher account tab: the teacher's name, roles, and sign-out.
class TeacherAccountTab extends ConsumerWidget {
  const TeacherAccountTab({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final auth = ref.watch(authControllerProvider);
    final principal = auth is AuthAuthenticated ? auth.principal : null;
    final s = ref.watch(stringsProvider);
    final profile = ref.watch(teacherProfileProvider).valueOrNull;

    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        const Center(child: CircleAvatar(radius: 36, child: Icon(Icons.person, size: 36))),
        const SizedBox(height: 24),
        Card(
          child: Column(
            children: [
              ListTile(
                leading: const Icon(Icons.badge_outlined),
                title: Text(s.t('account.roles')),
                subtitle: Text(principal?.roles.join(', ') ?? '—'),
              ),
              const Divider(height: 1),
              ListTile(
                leading: const Icon(Icons.person_outline),
                title: Text(s.t('account.name')),
                subtitle: Text(profile?.name(s.lang) ?? '—'),
              ),
            ],
          ),
        ),
        const SizedBox(height: 16),
        const Card(child: AppLockTile()),
        if (ref.watch(identityFormProvider) != null) ...[
          const SizedBox(height: 8),
          Card(
            child: ListTile(
              leading: const Icon(Icons.key_outlined),
              title: Text(s.t('twoStep.title')),
              trailing: const Icon(Icons.chevron_right),
              onTap: () => Navigator.of(
                context,
              ).push(MaterialPageRoute<void>(builder: (_) => const TwoStepScreen())),
            ),
          ),
        ],
        const SizedBox(height: 24),
        FilledButton.icon(
          onPressed: () => ref.read(authControllerProvider.notifier).logout(),
          icon: const Icon(Icons.logout),
          label: Text(s.t('common.signOut')),
        ),
      ],
    );
  }
}
