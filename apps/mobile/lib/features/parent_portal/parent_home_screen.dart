import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:intl/intl.dart';

import '../../core/theme/tokens.dart';
import '../../l10n/formats.dart';
import '../../l10n/strings.dart';
import '../academics/academics_providers.dart';
import '../academics/child_record_providers.dart';
import '../academics/child_record_view.dart';
import '../academics/class_news_providers.dart';
import '../academics/class_news_view.dart';
import '../communication/messages_screen.dart';
import '../communication/notifications_providers.dart';
import '../shell/dashboard_widgets.dart';
import '../student/student_ui.dart';
import 'parent_documents_screen.dart';
import 'parent_portal_providers.dart';
import 'parent_requests_screen.dart';
import 'parent_ui.dart';

/// Parent Home (owner, 26 Dec 2026): the child's name with a menu on the still teal top, then
/// the next exam, today's tiles, quick actions, the daily summary, the child at school, and what
/// needs the parent.
class ParentDashboardTab extends ConsumerWidget {
  const ParentDashboardTab({
    super.key,
    required this.onOpenBus,
    required this.onOpenGrades,
    required this.onOpenRequests,
  });

  final VoidCallback onOpenBus;
  final VoidCallback onOpenGrades;
  final ValueChanged<int> onOpenRequests;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(stringsProvider);
    final f = ref.watch(formatsProvider);
    final name = childFirstName(ref, fallback: s.t('parent.tab.home'));
    final days = ref.watch(childAttendanceProvider).valueOrNull;
    final today = DateTime.now();
    final todayRow = (days ?? const []).where(
      (d) => d.date.year == today.year && d.date.month == today.month && d.date.day == today.day,
    );
    final chip = todayRow.isEmpty
        ? null
        : StudentStatusChip(
            live: !todayRow.first.isAbsent,
            text: switch (todayRow.first.status) {
              'ABSENT' => s.t('parent.home.absentToday'),
              'LATE' => s.t('parent.home.lateToday'),
              'EXCUSED' => s.t('parent.home.excusedToday'),
              _ => s.t('parent.home.atSchool'),
            },
          );

    return ParentTealPage(
      eyebrow: DateFormat.MMMMEEEEd(f.lang).format(today),
      title: name,
      titleMenu: true,
      chip: chip,
      onRefresh: () async {
        ref.invalidate(childrenProvider);
        ref.invalidate(childDashboardProvider);
        ref.invalidate(classDaysProvider);
        ref.invalidate(examSchedulesProvider);
        ref.invalidate(childBehaviorProvider);
        ref.invalidate(badgesProvider);
        ref.invalidate(childAttendanceProvider);
        ref.invalidate(unreadCountProvider);
        final id = ref.read(selectedChildIdProvider);
        if (id != null) ref.invalidate(gradeReportProvider(id));
      },
      slivers: [
        SliverToBoxAdapter(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              const SizedBox(height: AppSpace.sm),
              const _NextExam(),
              _Today(onOpenBus: onOpenBus, onOpenGrades: onOpenGrades, onOpenRequests: onOpenRequests),
              _QuickActions(onOpenRequests: onOpenRequests),
              const _DailySummary(),
              _ChildAtSchool(name: name),
              _NeedsYou(onOpenRequests: onOpenRequests),
            ],
          ),
        ),
      ],
    );
  }
}

class _NextExam extends ConsumerWidget {
  const _NextExam();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final upcoming = upcomingExams(ref.watch(examSchedulesProvider).valueOrNull ?? const []);
    if (upcoming.isEmpty) return const SizedBox.shrink();
    return Padding(
      padding: const EdgeInsets.only(top: AppSpace.sm),
      child: NextExamCard(
        next: upcoming.first,
        left: upcoming.length,
        onSeeAll: () => Navigator.of(context).push(
          MaterialPageRoute<void>(builder: (_) => const ClassNewsScreen(examsOnly: true)),
        ),
      ),
    );
  }
}

class _Today extends ConsumerWidget {
  const _Today({required this.onOpenBus, required this.onOpenGrades, required this.onOpenRequests});

  final VoidCallback onOpenBus;
  final VoidCallback onOpenGrades;
  final ValueChanged<int> onOpenRequests;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(stringsProvider);
    final f = ref.watch(formatsProvider);
    final dash = ref.watch(childDashboardProvider);
    final id = ref.watch(selectedChildIdProvider);
    final report = id == null ? null : ref.watch(gradeReportProvider(id)).valueOrNull;
    final dark = Theme.of(context).brightness == Brightness.dark;
    final green = dark ? const Color(0xFF30D158) : const Color(0xFF248A3D);
    final orange = dark ? const Color(0xFFFF9F0A) : const Color(0xFFC93400);
    final blue = dark ? const Color(0xFF409CFF) : const Color(0xFF0062CE);
    final purple = dark ? const Color(0xFFDA8FFF) : const Color(0xFF8944AB);

    return dash.when(
      loading: () => const Padding(
        padding: EdgeInsets.all(AppSpace.xl),
        child: Center(child: CircularProgressIndicator()),
      ),
      error: (e, _) => Padding(
        padding: const EdgeInsets.only(top: AppSpace.lg),
        child: StudentQuiet(
          text: s.t('common.loadError'),
          action: s.t('common.retry'),
          onAction: () => ref.invalidate(childDashboardProvider),
        ),
      ),
      data: (d) {
        if (d == null) {
          return Padding(
            padding: const EdgeInsets.only(top: AppSpace.lg),
            child: StudentQuiet(text: s.t('empty.noChildren')),
          );
        }
        final rate = attendanceRate(d.attendanceLast30Days);
        return Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            StudentSectionTitle(title: s.t('student.home.today')),
            ParentTileGrid(
              children: [
                ParentTile(
                  icon: Icons.directions_walk_rounded,
                  color: green,
                  label: s.t('record.attendance'),
                  value: rate == null ? '—' : f.number(rate),
                  unit: rate == null ? null : '%',
                  note: s.t('parent.home.last30'),
                ),
                ParentTile(
                  icon: Icons.directions_bus_rounded,
                  color: orange,
                  label: s.t('bus.tab'),
                  value: s.t('parent.home.busSee'),
                  note: s.t('parent.home.busNote'),
                  onTap: onOpenBus,
                ),
                ParentTile(
                  icon: Icons.menu_book_rounded,
                  color: blue,
                  label: s.t('parent.home.homework'),
                  value: f.number(d.upcomingHomework),
                  unit: s.t('student.home.due'),
                  note: s.t('parent.home.upcoming'),
                ),
                ParentTile(
                  icon: Icons.star_rounded,
                  color: purple,
                  label: s.t('parent.tab.grades'),
                  value: report == null || report.subjects.isEmpty
                      ? '—'
                      : f.number(report.overallPercent.round()),
                  unit: report == null || report.subjects.isEmpty ? null : '%',
                  note: s.t('parent.grades.average'),
                  onTap: onOpenGrades,
                ),
              ],
            ),
          ],
        );
      },
    );
  }
}

class _QuickActions extends ConsumerWidget {
  const _QuickActions({required this.onOpenRequests});

  final ValueChanged<int> onOpenRequests;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(stringsProvider);
    final name = childFirstName(ref);
    final childId = ref.watch(selectedChildIdProvider);
    final unread = ref.watch(unreadCountProvider).valueOrNull ?? 0;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        StudentSectionTitle(title: s.t('parent.home.quick')),
        ParentTileGrid(
          children: [
            ParentQuickAction(
              icon: Icons.event_busy_outlined,
              title: s.t('parent.home.askLeave'),
              subtitle: s.t('parent.home.askLeaveHint'),
              onTap: () => showNewLeaveSheet(context),
            ),
            ParentQuickAction(
              icon: Icons.groups_outlined,
              title: s.t('parent.home.bookMeeting'),
              subtitle: s.f('parent.home.bookMeetingHint', {'name': name}),
              onTap: () => onOpenRequests(1),
            ),
            ParentQuickAction(
              icon: Icons.upload_file_outlined,
              title: s.t('parent.home.addDocument'),
              subtitle: s.f('parent.home.addDocumentHint', {'name': name}),
              onTap: childId == null ? null : () => pickAndUploadDocument(context, ref, childId),
            ),
            ParentQuickAction(
              ask: false,
              icon: Icons.notifications_none_rounded,
              title: s.t('parent.home.messages'),
              subtitle: unread == 0
                  ? s.t('parent.home.noUnread')
                  : s.f('parent.home.unread', {'n': ref.watch(formatsProvider).number(unread)}),
              onTap: () => Navigator.of(context).push(
                MaterialPageRoute<void>(builder: (_) => const MessagesScreen()),
              ),
            ),
          ],
        ),
      ],
    );
  }
}

class _DailySummary extends ConsumerWidget {
  const _DailySummary();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(stringsProvider);
    final days = ref.watch(classDaysProvider).valueOrNull ?? const [];
    if (days.isEmpty) return const SizedBox.shrink();
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        StudentSectionTitle(
          title: s.t('parent.home.summary'),
          action: dayLabel(s, s.lang, days.first.date),
          onAction: () => Navigator.of(context).push(
            MaterialPageRoute<void>(builder: (_) => const ClassNewsScreen()),
          ),
        ),
        ClassDayCard(day: days.first),
      ],
    );
  }
}

class _ChildAtSchool extends StatelessWidget {
  const _ChildAtSchool({required this.name});

  final String name;

  @override
  Widget build(BuildContext context) {
    if (name.isEmpty) return const SizedBox.shrink();
    return Padding(
      padding: const EdgeInsets.only(top: AppSpace.sm),
      child: ChildAtSchoolSection(childName: name),
    );
  }
}

class _NeedsYou extends ConsumerWidget {
  const _NeedsYou({required this.onOpenRequests});

  final ValueChanged<int> onOpenRequests;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(stringsProvider);
    final f = ref.watch(formatsProvider);
    final d = ref.watch(childDashboardProvider).valueOrNull;
    if (d == null) return const SizedBox.shrink();
    final owed = double.tryParse(d.outstandingBalance) ?? 0;
    final rows = <Widget>[
      if (owed > 0)
        ParentRow(
          icon: Icons.account_balance_wallet_outlined,
          iconColor: StudentWarm.of(context),
          title: s.t('parent.home.fees'),
          subtitle: s.f('parent.home.feesOwed', {'amount': d.outstandingBalance}),
        ),
      if (d.pendingLeaveRequests > 0)
        ParentRow(
          icon: Icons.event_busy_outlined,
          title: s.t('parent.home.leaveWaiting'),
          subtitle: s.f('parent.home.leaveWaitingN', {'n': f.number(d.pendingLeaveRequests)}),
          onTap: () => onOpenRequests(0),
        ),
      if (d.upcomingPtmBookings > 0)
        ParentRow(
          icon: Icons.groups_outlined,
          title: s.t('parent.home.meetingsBooked'),
          subtitle: s.f('parent.home.meetingsBookedN', {'n': f.number(d.upcomingPtmBookings)}),
          onTap: () => onOpenRequests(1),
        ),
    ];
    if (rows.isEmpty) return const SizedBox.shrink();
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        StudentSectionTitle(title: s.t('parent.home.needsYou')),
        StudentPanelRows(children: rows),
      ],
    );
  }
}
