import 'dart:ui' as ui;

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:intl/intl.dart';

import '../../core/theme/tokens.dart';
import '../../data/bus/bus_api.dart';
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
import 'parent_bus_day.dart';
import 'parent_documents_screen.dart';
import 'parent_portal_providers.dart';
import 'parent_requests_screen.dart';
import 'parent_ui.dart';

/// Parent Home (owner, 29 Dec 2026, look B): a teal top with the date, a big switch between the
/// children, the picked child's name, class and status, the day from the bus, and three numbers.
/// The whole screen scrolls except the switch, which stays in its one place (owner: "all the
/// screen will scroll but the switch"). Home is the only place to switch children.
class ParentDashboardTab extends ConsumerStatefulWidget {
  const ParentDashboardTab({
    super.key,
    required this.onOpenBus,
    required this.onOpenGrades,
    required this.onOpenRequests,
    this.now,
  });

  final VoidCallback onOpenBus;
  final VoidCallback onOpenGrades;
  final ValueChanged<int> onOpenRequests;

  /// Fixed clock for tests and screenshots.
  final DateTime? now;

  @override
  ConsumerState<ParentDashboardTab> createState() => _ParentDashboardTabState();
}

class _ParentDashboardTabState extends ConsumerState<ParentDashboardTab> {
  /// Where the switch stays, below the safe area: under the date row.
  static const _switchTop = 8.0 + 44 + 10;

  Future<void> _refresh() async {
    ref.invalidate(childrenProvider);
    ref.invalidate(childDashboardProvider);
    ref.invalidate(classDaysProvider);
    ref.invalidate(examSchedulesProvider);
    ref.invalidate(childBehaviorProvider);
    ref.invalidate(badgesProvider);
    ref.invalidate(childAttendanceProvider);
    ref.invalidate(unreadCountProvider);
    final id = ref.read(selectedChildIdProvider);
    if (id != null) {
      ref.invalidate(gradeReportProvider(id));
      ref.invalidate(childBusTodayProvider(id));
    }
  }

  @override
  Widget build(BuildContext context) {
    final safeTop = MediaQuery.paddingOf(context).top;
    final bottom = MediaQuery.paddingOf(context).bottom;
    final children = ref.watch(childrenProvider).valueOrNull ?? const [];
    final canSwitch = children.length > 1;

    return ColoredBox(
      color: studentPageColor(context),
      child: AnnotatedRegion<SystemUiOverlayStyle>(
        value: SystemUiOverlayStyle.light,
        child: Stack(
          children: [
            RefreshIndicator.adaptive(
              onRefresh: _refresh,
              edgeOffset: safeTop,
              child: CustomScrollView(
                slivers: [
                  SliverToBoxAdapter(
                    child: _Hero(
                      canSwitch: canSwitch,
                      now: widget.now,
                      onOpenBus: widget.onOpenBus,
                      onOpenGrades: widget.onOpenGrades,
                    ),
                  ),
                  SliverToBoxAdapter(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        const _NextExam(),
                        const _Actions(),
                        _NeedsYou(onOpenRequests: widget.onOpenRequests),
                        const _DailySummary(),
                        const _ChildAtSchool(),
                        SizedBox(height: bottom + AppSpace.xxl + 72),
                      ],
                    ),
                  ),
                ],
              ),
            ),
            // Everything scrolls except the children switch, which stays in this one place.
            if (canSwitch)
              PositionedDirectional(
                top: safeTop + _switchTop,
                start: AppSpace.lg,
                end: AppSpace.lg,
                child: const ChildSwitch(),
              ),
          ],
        ),
      ),
    );
  }
}

/// The two teal shades of the Home top: the fixed bar is the first, the child's part fades to the
/// second.
List<Color> _teal(BuildContext context) => Theme.of(context).brightness == Brightness.dark
    ? const [Color(0xFF03252B), Color(0xFF02161A)]
    : const [Color(0xFF074650), Color(0xFF033038)];

/// The big switch between the parent's children: one segment per child, the picked one white.
/// A solid dark teal bar, so it reads both on the teal top and over the page scrolling under it.
class ChildSwitch extends ConsumerWidget {
  const ChildSwitch({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(stringsProvider);
    final children = ref.watch(childrenProvider).valueOrNull ?? const [];
    final selected = ref.watch(selectedChildIdProvider);
    final theme = Theme.of(context);
    final many = children.length > 3;

    Widget segment(int i) {
      final c = children[i];
      final name = s.lang == 'ar' ? c.firstNameAr : c.firstNameEn;
      final on = c.studentId == selected;
      return Semantics(
        button: true,
        selected: on,
        label: s.f('parent.home.showChild', {'name': name}),
        excludeSemantics: true,
        child: GestureDetector(
          behavior: HitTestBehavior.opaque,
          onTap: () {
            if (on) return;
            HapticFeedback.selectionClick();
            ref.read(selectedChildIdProvider.notifier).state = c.studentId;
          },
          child: AnimatedContainer(
            duration: const Duration(milliseconds: 180),
            height: 44,
            padding: const EdgeInsets.symmetric(horizontal: AppSpace.sm),
            decoration: BoxDecoration(
              color: on ? Colors.white : Colors.transparent,
              borderRadius: BorderRadius.circular(16),
              boxShadow: on
                  ? [
                      BoxShadow(
                        color: Colors.black.withValues(alpha: 0.18),
                        blurRadius: 6,
                        offset: const Offset(0, 2),
                      ),
                    ]
                  : null,
            ),
            child: Row(
              mainAxisSize: many ? MainAxisSize.min : MainAxisSize.max,
              mainAxisAlignment: MainAxisAlignment.center,
              children: [
                _MiniAvatar(name: name, index: i),
                const SizedBox(width: 8),
                Flexible(
                  child: Text(
                    name,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: theme.textTheme.titleMedium?.copyWith(
                      fontWeight: FontWeight.w600,
                      color: on ? ParentTeal.deep : Colors.white.withValues(alpha: 0.85),
                    ),
                  ),
                ),
              ],
            ),
          ),
        ),
      );
    }

    final row = many
        ? SingleChildScrollView(
            scrollDirection: Axis.horizontal,
            child: Row(
              children: [
                for (var i = 0; i < children.length; i++) ...[
                  if (i > 0) const SizedBox(width: 6),
                  segment(i),
                ],
              ],
            ),
          )
        : Row(
            children: [
              for (var i = 0; i < children.length; i++) ...[
                if (i > 0) const SizedBox(width: 6),
                Expanded(child: segment(i)),
              ],
            ],
          );

    // Liquid Glass: a frosted, see-through bar; the page shows softly through it as it scrolls.
    return ClipRRect(
      borderRadius: BorderRadius.circular(20),
      child: BackdropFilter(
        filter: ui.ImageFilter.blur(sigmaX: 18, sigmaY: 18),
        child: Container(
          padding: const EdgeInsets.all(4),
          decoration: BoxDecoration(
            color: const Color(0xFF042A30).withValues(alpha: 0.72),
            borderRadius: BorderRadius.circular(20),
            border: Border.all(color: Colors.white.withValues(alpha: 0.22), width: 0.8),
          ),
          child: row,
        ),
      ),
    );
  }
}

/// Each child keeps one colour for their initial: gold, periwinkle, mint, rose.
const _avatarColours = [
  (bg: Color(0xFFF4C95D), fg: Color(0xFF3B2A05)),
  (bg: Color(0xFF9DB4FF), fg: Color(0xFF14204A)),
  (bg: Color(0xFF8FDCC2), fg: Color(0xFF0B3B2E)),
  (bg: Color(0xFFF5A9B8), fg: Color(0xFF4A1020)),
];

String _initial(String name) => name.trim().isEmpty ? '?' : name.trim().characters.first.toUpperCase();

class _MiniAvatar extends StatelessWidget {
  const _MiniAvatar({required this.name, required this.index, this.size = 28});

  final String name;
  final int index;
  final double size;

  @override
  Widget build(BuildContext context) {
    final c = _avatarColours[index % _avatarColours.length];
    return Container(
      width: size,
      height: size,
      alignment: Alignment.center,
      decoration: BoxDecoration(color: c.bg, shape: BoxShape.circle),
      child: Text(
        _initial(name),
        style: TextStyle(color: c.fg, fontWeight: FontWeight.w700, fontSize: size * 0.45),
      ),
    );
  }
}

/// The teal top, which scrolls: date and bell, room for the switch, the child, day line, numbers.
class _Hero extends ConsumerWidget {
  const _Hero({required this.canSwitch, required this.onOpenBus, required this.onOpenGrades, this.now});

  final bool canSwitch;
  final VoidCallback onOpenBus;
  final VoidCallback onOpenGrades;
  final DateTime? now;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(stringsProvider);
    final f = ref.watch(formatsProvider);
    final theme = Theme.of(context);
    final safeTop = MediaQuery.paddingOf(context).top;
    final glass = theme.copyWith(
      iconTheme: theme.iconTheme.copyWith(color: Colors.white),
      iconButtonTheme: IconButtonThemeData(
        style: IconButton.styleFrom(
          foregroundColor: Colors.white,
          backgroundColor: Colors.white.withValues(alpha: 0.16),
          fixedSize: const Size(44, 44),
          shape: CircleBorder(side: BorderSide(color: Colors.white.withValues(alpha: 0.3), width: 0.5)),
        ),
      ),
    );
    final today = now ?? DateTime.now();
    final children = ref.watch(childrenProvider).valueOrNull ?? const [];
    final id = ref.watch(selectedChildIdProvider);
    final index = children.indexWhere((c) => c.studentId == id);
    final child = index < 0 ? null : children[index];
    final first = child == null ? '' : (s.lang == 'ar' ? child.firstNameAr : child.firstNameEn);
    final full = child == null ? '' : (s.lang == 'ar' ? child.fullNameAr : child.fullNameEn);
    const white = Colors.white;

    // The class, from the class's daily summaries (the children list has no class names).
    final days = ref.watch(classDaysProvider).valueOrNull ?? const [];
    final withClass = days.where((d) => d.sectionName != null || d.gradeNameEn != null).firstOrNull;
    final grade = withClass == null ? null : (s.lang == 'ar' ? withClass.gradeNameAr : withClass.gradeNameEn);
    final classLine = [
      if (grade != null && grade.isNotEmpty) grade,
      if (withClass?.sectionName case final sec? when sec.isNotEmpty) sec,
    ].join(' · ');

    // Today's attendance, as the status chip.
    final attendance = ref.watch(childAttendanceProvider).valueOrNull ?? const [];
    final todayRow = attendance
        .where((d) => d.date.year == today.year && d.date.month == today.month && d.date.day == today.day)
        .firstOrNull;
    final chip = todayRow == null
        ? null
        : StudentStatusChip(
            live: !todayRow.isAbsent,
            text: switch (todayRow.status) {
              'ABSENT' => s.t('parent.home.absentToday'),
              'LATE' => s.t('parent.home.lateToday'),
              'EXCUSED' => s.t('parent.home.excusedToday'),
              _ => s.t('parent.home.atSchool'),
            },
          );

    return DecoratedBox(
      decoration: BoxDecoration(
        gradient: LinearGradient(
          begin: Alignment.topCenter,
          end: Alignment.bottomCenter,
          colors: _teal(context),
        ),
      ),
      child: Padding(
        padding: EdgeInsets.fromLTRB(AppSpace.lg, safeTop + 8, AppSpace.lg, AppSpace.xl),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            SizedBox(
              height: 44,
              child: Row(
                children: [
                  const SizedBox(width: 4),
                  Expanded(
                    child: Text(
                      DateFormat.MMMMEEEEd(f.lang).format(today),
                      maxLines: 1,
                      style: theme.textTheme.titleSmall?.copyWith(
                        color: Colors.white.withValues(alpha: 0.8),
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                  ),
                  Theme(data: glass, child: const MessagesBellButton()),
                ],
              ),
            ),
            // Room for the switch, which stays on top while this scrolls.
            SizedBox(height: canSwitch ? 10 + 54 + AppSpace.lg : AppSpace.lg),
            if (child == null)
              Padding(
                padding: const EdgeInsets.symmetric(vertical: AppSpace.lg),
                child: Text(
                  s.t('empty.noChildren'),
                  style: theme.textTheme.titleMedium?.copyWith(color: white),
                ),
              )
            else ...[
              Row(
                crossAxisAlignment: CrossAxisAlignment.center,
                children: [
                  Container(
                    decoration: BoxDecoration(
                      shape: BoxShape.circle,
                      border: Border.all(color: white.withValues(alpha: 0.85), width: 3),
                    ),
                    child: _MiniAvatar(name: first, index: index, size: 62),
                  ),
                  const SizedBox(width: AppSpace.md),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Semantics(
                          header: true,
                          child: Text(
                            full,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: theme.textTheme.headlineSmall?.copyWith(
                              color: white,
                              fontWeight: FontWeight.w700,
                            ),
                          ),
                        ),
                        if (classLine.isNotEmpty)
                          Text(
                            classLine,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: theme.textTheme.bodyMedium?.copyWith(color: white.withValues(alpha: 0.8)),
                          ),
                        if (chip != null) ...[const SizedBox(height: 8), chip],
                      ],
                    ),
                  ),
                ],
              ),
              _DayLine(studentId: child.studentId, onTap: onOpenBus),
              const SizedBox(height: AppSpace.lg),
              _Numbers(studentId: child.studentId, onOpenGrades: onOpenGrades),
            ],
          ],
        ),
      ),
    );
  }
}

/// The child's day from the bus: on the bus, at school, bus home, home. Done steps are gold with
/// their time; the rest are open circles. Hidden when the child has no bus.
class _DayLine extends ConsumerWidget {
  const _DayLine({required this.studentId, required this.onTap});

  final String studentId;
  final VoidCallback onTap;

  static const _steps = [
    ('BOARD_AM', 'parent.day.onBus'),
    ('ARRIVE_SCHOOL', 'parent.day.atSchool'),
    ('BOARD_PM', 'parent.day.busHome'),
    ('ARRIVE_HOME', 'parent.day.home'),
  ];

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(stringsProvider);
    final events = ref.watch(childBusTodayProvider(studentId)).valueOrNull;
    if (events == null) return const SizedBox.shrink();
    final theme = Theme.of(context);
    const gold = Color(0xFFF4C95D);
    BusDayEvent? find(String kind) => events.where((e) => e.event == kind).lastOrNull;
    final done = [for (final st in _steps) find(st.$1)];
    final last = done.lastIndexWhere((e) => e != null);

    return Semantics(
      button: true,
      label: s.t('parent.day.open'),
      child: GestureDetector(
        behavior: HitTestBehavior.opaque,
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.only(top: AppSpace.lg),
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              for (var i = 0; i < _steps.length; i++)
                Expanded(
                  child: Column(
                    children: [
                      SizedBox(
                        height: 26,
                        child: Stack(
                          alignment: Alignment.center,
                          children: [
                            Row(
                              children: [
                                Expanded(
                                  child: i == 0
                                      ? const SizedBox()
                                      : Container(
                                          height: 3,
                                          color: i <= last ? gold : Colors.white.withValues(alpha: 0.25),
                                        ),
                                ),
                                const SizedBox(width: 26),
                                Expanded(
                                  child: i == _steps.length - 1
                                      ? const SizedBox()
                                      : Container(
                                          height: 3,
                                          color: i < last ? gold : Colors.white.withValues(alpha: 0.25),
                                        ),
                                ),
                              ],
                            ),
                            Container(
                              width: 24,
                              height: 24,
                              decoration: BoxDecoration(
                                shape: BoxShape.circle,
                                color: done[i] != null ? gold : ParentTeal.deep,
                                border: Border.all(
                                  color: done[i] != null ? gold : Colors.white.withValues(alpha: 0.4),
                                  width: 3,
                                ),
                              ),
                            ),
                          ],
                        ),
                      ),
                      const SizedBox(height: 6),
                      Text(
                        done[i] == null ? '—' : DateFormat.jm(s.lang).format(done[i]!.at.toLocal()),
                        style: theme.textTheme.labelLarge?.copyWith(
                          color: Colors.white,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                      Text(
                        s.t(_steps[i].$2),
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: theme.textTheme.bodySmall?.copyWith(
                          color: Colors.white.withValues(alpha: 0.72),
                        ),
                      ),
                    ],
                  ),
                ),
            ],
          ),
        ),
      ),
    );
  }
}

/// Attendance, grades and homework, in one band on the teal top.
class _Numbers extends ConsumerWidget {
  const _Numbers({required this.studentId, required this.onOpenGrades});

  final String studentId;
  final VoidCallback onOpenGrades;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(stringsProvider);
    final f = ref.watch(formatsProvider);
    final theme = Theme.of(context);
    final d = ref.watch(childDashboardProvider).valueOrNull;
    final report = ref.watch(gradeReportProvider(studentId)).valueOrNull;
    final rate = d == null ? null : attendanceRate(d.attendanceLast30Days);
    final grades = report == null || report.subjects.isEmpty ? null : report.overallPercent.round();

    Widget cell(String value, String label, {VoidCallback? onTap}) => Expanded(
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(14),
        child: Padding(
          padding: const EdgeInsets.symmetric(vertical: AppSpace.md),
          child: Column(
            children: [
              Text(
                value,
                style: theme.textTheme.headlineSmall?.copyWith(
                  color: Colors.white,
                  fontWeight: FontWeight.w700,
                ),
              ),
              const SizedBox(height: 2),
              Text(
                label,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: theme.textTheme.bodySmall?.copyWith(color: Colors.white.withValues(alpha: 0.8)),
              ),
            ],
          ),
        ),
      ),
    );
    Widget rule() => Container(width: 1, height: 36, color: Colors.white.withValues(alpha: 0.14));

    return Material(
      color: Colors.white.withValues(alpha: 0.1),
      borderRadius: BorderRadius.circular(18),
      child: Row(
        children: [
          cell(rate == null ? '—' : '${f.number(rate)}%', s.t('record.attendance')),
          rule(),
          cell(grades == null ? '—' : '${f.number(grades)}%', s.t('parent.tab.grades'), onTap: onOpenGrades),
          rule(),
          cell(d == null ? '—' : f.number(d.upcomingHomework), s.t('parent.home.homeworkDue')),
        ],
      ),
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
      padding: const EdgeInsets.only(top: AppSpace.lg),
      child: NextExamCard(
        next: upcoming.first,
        left: upcoming.length,
        onSeeAll: () => Navigator.of(
          context,
        ).push(MaterialPageRoute<void>(builder: (_) => const ClassNewsScreen(examsOnly: true))),
      ),
    );
  }
}

/// "For Lina": ask for leave, add a document, messages.
class _Actions extends ConsumerWidget {
  const _Actions();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(stringsProvider);
    final f = ref.watch(formatsProvider);
    final name = childFirstName(ref);
    final childId = ref.watch(selectedChildIdProvider);
    final unread = ref.watch(unreadCountProvider).valueOrNull ?? 0;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        StudentSectionTitle(
          title: name.isEmpty ? s.t('parent.home.quick') : s.f('parent.home.forChild', {'name': name}),
        ),
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: AppSpace.lg),
          child: IntrinsicHeight(
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Expanded(
                  child: _Action(
                    icon: Icons.event_busy_outlined,
                    title: s.t('parent.home.askLeave'),
                    onTap: () => showNewLeaveSheet(context),
                  ),
                ),
                const SizedBox(width: AppSpace.sm),
                Expanded(
                  child: _Action(
                    icon: Icons.upload_file_outlined,
                    title: s.t('parent.home.addDocument'),
                    onTap: childId == null ? null : () => pickAndUploadDocument(context, ref, childId),
                  ),
                ),
                const SizedBox(width: AppSpace.sm),
                Expanded(
                  child: _Action(
                    light: true,
                    icon: Icons.chat_bubble_outline_rounded,
                    title: s.t('parent.home.messages'),
                    note: unread == 0
                        ? s.t('parent.home.noUnread')
                        : s.f('parent.home.unreadShort', {'n': f.number(unread)}),
                    onTap: () => Navigator.of(
                      context,
                    ).push(MaterialPageRoute<void>(builder: (_) => const MessagesScreen())),
                  ),
                ),
              ],
            ),
          ),
        ),
      ],
    );
  }
}

class _Action extends StatelessWidget {
  const _Action({
    required this.icon,
    required this.title,
    required this.onTap,
    this.note,
    this.light = false,
  });

  final IconData icon;
  final String title;
  final String? note;
  final VoidCallback? onTap;
  final bool light;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final colors = theme.colorScheme;
    final fg = colors.onSurface;
    return Semantics(
      button: true,
      child: Material(
        color: studentPanelColor(context),
        borderRadius: BorderRadius.circular(16),
        clipBehavior: Clip.antiAlias,
        child: Ink(
          child: InkWell(
            onTap: onTap,
            child: Padding(
              padding: const EdgeInsets.all(AppSpace.lg - 4),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Container(
                    width: 32,
                    height: 32,
                    decoration: BoxDecoration(
                      color: studentAccent(context).withValues(alpha: 0.12),
                      borderRadius: BorderRadius.circular(8),
                    ),
                    child: Icon(icon, size: 20, color: studentAccent(context)),
                  ),
                  const SizedBox(height: AppSpace.lg),
                  const Spacer(),
                  Text(
                    title,
                    style: theme.textTheme.titleSmall?.copyWith(color: fg, fontWeight: FontWeight.w600),
                  ),
                  if (note != null)
                    Text(
                      note!,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: theme.textTheme.bodySmall?.copyWith(color: colors.onSurfaceVariant),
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

/// What needs the parent for this child: fees still to pay and leave requests waiting.
class _NeedsYou extends ConsumerWidget {
  const _NeedsYou({required this.onOpenRequests});

  final ValueChanged<int> onOpenRequests;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(stringsProvider);
    final f = ref.watch(formatsProvider);
    final theme = Theme.of(context);
    final d = ref.watch(childDashboardProvider).valueOrNull;
    if (d == null) return const SizedBox.shrink();
    final name = childFirstName(ref);
    final owed = double.tryParse(d.outstandingBalance) ?? 0;
    final rows = <Widget>[
      if (owed > 0)
        ParentRow(
          leading: const _RowIcon(Icons.account_balance_wallet_outlined),
          title: s.f('parent.home.childFees', {'name': name}),
          subtitle: s.t('parent.home.stillToPay'),
          chevron: false,
          trailing: Text(
            d.outstandingBalance,
            style: theme.textTheme.titleMedium?.copyWith(
              color: theme.colorScheme.error,
              fontWeight: FontWeight.w700,
            ),
          ),
        ),
      if (d.pendingLeaveRequests > 0)
        ParentRow(
          leading: const _RowIcon(Icons.event_busy_outlined),
          title: s.t('parent.home.leaveWaiting'),
          subtitle: s.f('parent.home.leaveWaitingN', {'n': f.number(d.pendingLeaveRequests)}),
          onTap: () => onOpenRequests(0),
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

/// The one icon style of Home: an outline icon in the accent colour on a faint accent square.
class _RowIcon extends StatelessWidget {
  const _RowIcon(this.icon);

  final IconData icon;

  @override
  Widget build(BuildContext context) => Container(
    width: 32,
    height: 32,
    decoration: BoxDecoration(
      color: studentAccent(context).withValues(alpha: 0.12),
      borderRadius: BorderRadius.circular(8),
    ),
    child: Icon(icon, size: 20, color: studentAccent(context)),
  );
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
          onAction: () =>
              Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => const ClassNewsScreen())),
        ),
        ClassDayCard(day: days.first),
      ],
    );
  }
}

class _ChildAtSchool extends ConsumerWidget {
  const _ChildAtSchool();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final name = childFirstName(ref);
    if (name.isEmpty) return const SizedBox.shrink();
    return Padding(
      padding: const EdgeInsets.only(top: AppSpace.sm),
      child: ChildAtSchoolSection(childName: name),
    );
  }
}
