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
    final isAr = ref.watch(localeProvider).languageCode == 'ar';

    return ParentTealPage(
      title: s.t('parent.tab.you'),
      childMenu: false,
      bell: false,
      onRefresh: () async {
        ref.invalidate(childrenProvider);
        ref.invalidate(childDashboardForProvider);
      },
      slivers: [
        SliverToBoxAdapter(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              StudentSectionTitle(title: s.t('parent.you.children')),
              if (children.isEmpty)
                StudentQuiet(text: s.t('empty.noChildren'))
              else ...[
                StudentPanelRows(
                  children: [
                    for (final c in children)
                      ParentRow(
                        key: ValueKey('you-child-${c.studentId}'),
                        leading: ChildAvatar(name: isAr ? c.firstNameAr : c.firstNameEn, size: 30),
                        title: isAr ? '${c.firstNameAr} ${c.lastNameAr}' : '${c.firstNameEn} ${c.lastNameEn}',
                        chevron: false,
                      ),
                  ],
                ),
                StudentSectionTitle(title: s.t('parent.you.money')),
                StudentPanelRows(
                  children: [
                    for (final c in children)
                      _ChildFeesRow(
                        key: ValueKey('you-fees-${c.studentId}'),
                        studentId: c.studentId,
                        name: isAr ? c.firstNameAr : c.firstNameEn,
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

/// One child's fees under Money: what is owed, or nothing to pay.
class _ChildFeesRow extends ConsumerWidget {
  const _ChildFeesRow({super.key, required this.studentId, required this.name});

  final String studentId;
  final String name;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(stringsProvider);
    final dash = ref.watch(childDashboardForProvider(studentId));
    final balance = dash.valueOrNull?.outstandingBalance;
    final owed = double.tryParse(balance ?? '') ?? 0;
    return ParentRow(
      icon: Icons.account_balance_wallet_outlined,
      iconColor: StudentWarm.of(context),
      title: s.f('parent.you.feesFor', {'name': name}),
      subtitle: dash.isLoading
          ? '…'
          : dash.hasError || dash.valueOrNull == null
              ? s.t('parent.you.feesUnknown')
              : owed > 0
                  ? s.f('parent.home.feesOwed', {'amount': balance!})
                  : s.t('parent.you.nothingOwed'),
      chevron: false,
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
