import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../l10n/strings.dart';
import '../academics/class_news_providers.dart';
import '../academics/class_news_view.dart';
import '../academics/child_record_providers.dart';
import '../academics/child_record_view.dart';
import '../shell/dashboard_widgets.dart';
import '../student/student_ui.dart';
import 'parent_portal_providers.dart';

/// The parent dashboard tab: KPI metrics for the currently selected child.
/// The child switcher and app bar live in [ParentShell].
class ParentDashboardTab extends ConsumerWidget {
  const ParentDashboardTab({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final dashAsync = ref.watch(childDashboardProvider);
    final s = ref.watch(stringsProvider);
    return RefreshIndicator(
      onRefresh: () async {
        ref.invalidate(childrenProvider);
        ref.invalidate(childDashboardProvider);
        ref.invalidate(classDaysProvider);
        ref.invalidate(examSchedulesProvider);
        ref.invalidate(childBehaviorProvider);
        ref.invalidate(badgesProvider);
        ref.invalidate(childAttendanceProvider);
      },
      child: ListView(
        padding: const EdgeInsets.symmetric(vertical: 16),
        children: [
          const _FromSchool(),
          const _ChildAtSchool(),
          dashAsync.when(
            loading: () => const AsyncSection(loading: true, error: null, child: SizedBox()),
            error: (e, _) => AsyncSection(
              loading: false,
              error: e,
              onRetry: () => ref.invalidate(childDashboardProvider),
              child: const SizedBox(),
            ),
            data: (dash) {
              if (dash == null) {
                return Padding(
                  padding: const EdgeInsets.all(24),
                  child: Text(s.t('empty.noChildren')),
                );
              }
              final rate = attendanceRate(dash.attendanceLast30Days);
              return GridView.count(
                padding: const EdgeInsets.symmetric(horizontal: 16),
                crossAxisCount: 2,
                shrinkWrap: true,
                physics: const NeverScrollableScrollPhysics(),
                mainAxisSpacing: 12,
                crossAxisSpacing: 12,
                childAspectRatio: 1.5,
                children: [
                  MetricCard(
                    label: s.t('metric.attendance30'),
                    value: rate != null ? '$rate%' : '—',
                    icon: Icons.event_available,
                  ),
                  MetricCard(
                    label: s.t('metric.upcomingHomework'),
                    value: '${dash.upcomingHomework}',
                    icon: Icons.menu_book,
                  ),
                  MetricCard(
                    label: s.t('metric.outstanding'),
                    value: dash.outstandingBalance,
                    icon: Icons.account_balance_wallet,
                  ),
                  MetricCard(
                    label: s.t('metric.unread'),
                    value: '${dash.unreadNotifications}',
                    icon: Icons.notifications,
                  ),
                  MetricCard(
                    label: s.t('metric.pendingLeave'),
                    value: '${dash.pendingLeaveRequests}',
                    icon: Icons.beach_access,
                  ),
                  MetricCard(
                    label: s.t('metric.ptmBookings'),
                    value: '${dash.upcomingPtmBookings}',
                    icon: Icons.groups,
                  ),
                ],
              );
            },
          ),
        ],
      ),
    );
  }
}

/// The newest word from school for the selected child: the next exam and the latest daily
/// summary, with a way to all of them (owner, 26 Dec 2026: instead of the WhatsApp channel).
/// The selected child's behaviour notes, badges and attendance (owner, 26 Dec 2026).
class _ChildAtSchool extends ConsumerWidget {
  const _ChildAtSchool();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(stringsProvider);
    final id = ref.watch(selectedChildIdProvider);
    final children = ref.watch(childrenProvider).valueOrNull ?? const [];
    final child = children.where((c) => c.studentId == id).firstOrNull;
    if (child == null) return const SizedBox.shrink();
    return ChildAtSchoolSection(
      childName: s.lang == 'ar' ? child.firstNameAr : child.firstNameEn,
    );
  }
}

class _FromSchool extends ConsumerWidget {
  const _FromSchool();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(stringsProvider);
    final days = ref.watch(classDaysProvider).valueOrNull ?? const [];
    final upcoming = upcomingExams(ref.watch(examSchedulesProvider).valueOrNull ?? const []);
    if (days.isEmpty && upcoming.isEmpty) return const SizedBox.shrink();
    void openAll() => Navigator.of(context).push(
          MaterialPageRoute<void>(builder: (_) => const ClassNewsScreen()),
        );
    return Padding(
      padding: const EdgeInsets.only(bottom: 16),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          if (upcoming.isNotEmpty) ...[
            StudentSectionTitle(
              title: upcoming.first.schedule.title,
              action: s.t('classNews.seeAll'),
              onAction: openAll,
            ),
            NextExamCard(next: upcoming.first, left: upcoming.length),
          ],
          if (days.isNotEmpty) ...[
            StudentSectionTitle(
              title: dayLabel(s, s.lang, days.first.date),
              action: upcoming.isEmpty ? s.t('classNews.seeAll') : null,
              onAction: upcoming.isEmpty ? openAll : null,
            ),
            ClassDayCard(day: days.first),
          ],
        ],
      ),
    );
  }
}
