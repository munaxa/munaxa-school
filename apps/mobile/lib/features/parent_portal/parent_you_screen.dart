import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/theme/tokens.dart';
import '../../l10n/strings.dart';
import '../auth/auth_controller.dart';
import '../settings/app_lock_widgets.dart';
import '../settings/locale_controller.dart';
import '../settings/you_items.dart';
import '../student/student_ui.dart';
import 'parent_portal_providers.dart';
import 'parent_ui.dart';

/// You (owner, 26 Dec 2026): the parent's children, fees, security (password, how to delete my
/// account, privacy), settings (language, appearance, fingerprint lock), Sign out and the version.
class ParentYouTab extends ConsumerWidget {
  const ParentYouTab({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(stringsProvider);
    final children = ref.watch(childrenProvider).valueOrNull ?? const [];
    final selected = ref.watch(selectedChildIdProvider);
    final dash = ref.watch(childDashboardProvider).valueOrNull;
    final isAr = ref.watch(localeProvider).languageCode == 'ar';
    final owed = double.tryParse(dash?.outstandingBalance ?? '') ?? 0;
    final name = childFirstName(ref);

    return ParentTealPage(
      title: s.t('parent.tab.you'),
      childMenu: false,
      bell: false,
      onRefresh: () async {
        ref.invalidate(childrenProvider);
        ref.invalidate(childDashboardProvider);
      },
      slivers: [
        SliverToBoxAdapter(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              StudentSectionTitle(title: s.t('parent.you.children')),
              if (children.isEmpty)
                StudentQuiet(text: s.t('empty.noChildren'))
              else
                StudentPanelRows(
                  children: [
                    for (final c in children)
                      ParentRow(
                        leading: ChildAvatar(name: isAr ? c.firstNameAr : c.firstNameEn, size: 30),
                        title: isAr ? '${c.firstNameAr} ${c.lastNameAr}' : '${c.firstNameEn} ${c.lastNameEn}',
                        subtitle: c.studentId == selected ? s.t('parent.you.showing') : null,
                        trailing: c.studentId == selected
                            ? Icon(Icons.check_rounded, color: studentAccent(context))
                            : null,
                        chevron: false,
                        onTap: () => ref.read(selectedChildIdProvider.notifier).state = c.studentId,
                      ),
                  ],
                ),
              if (dash != null) ...[
                StudentSectionTitle(title: s.t('parent.you.money')),
                StudentPanelRows(
                  children: [
                    ParentRow(
                      icon: Icons.account_balance_wallet_outlined,
                      iconColor: StudentWarm.of(context),
                      title: s.f('parent.you.feesFor', {'name': name}),
                      subtitle: owed > 0
                          ? s.f('parent.home.feesOwed', {'amount': dash.outstandingBalance})
                          : s.t('parent.you.nothingOwed'),
                    ),
                  ],
                ),
              ],
              StudentSectionTitle(title: s.t('you.security')),
              StudentPanelRows(
                children: [for (final item in youSecurityItems(context, ref)) parentYouRow(context, item)],
              ),
              StudentSectionTitle(title: s.t('parent.you.settings')),
              StudentPanelRows(
                children: [
                  for (final item in youSettingsItems(context, ref)) parentYouRow(context, item),
                  const AppLockTile(),
                ],
              ),
              const SizedBox(height: AppSpace.xl),
              StudentPanel(
                child: InkWell(
                  onTap: () => ref.read(authControllerProvider.notifier).logout(),
                  child: Padding(
                    padding: const EdgeInsets.all(AppSpace.lg),
                    child: Center(
                      child: Text(
                        s.t('common.signOut'),
                        style: Theme.of(context).textTheme.titleMedium?.copyWith(
                          color: Theme.of(context).colorScheme.error,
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
        ),
      ],
    );
  }
}

/// A You row in the Parent and Student look.
Widget parentYouRow(BuildContext context, YouItem item) => ParentRow(
  key: item.key,
  icon: item.icon,
  iconColor: item.color,
  title: item.title,
  subtitle: item.detail,
  trailing: youTrailing(context, item),
  chevron: !item.external,
  onTap: item.onTap,
);
