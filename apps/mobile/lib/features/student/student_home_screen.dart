import 'dart:async';
import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:intl/intl.dart' hide TextDirection;

import '../../core/theme/tokens.dart';
import '../../data/bus/bus_api.dart';
import '../../data/student/student_api.dart';
import '../../l10n/formats.dart';
import '../../l10n/strings.dart';
import '../academics/child_record_providers.dart';
import '../academics/class_news_providers.dart';
import '../academics/class_news_view.dart';
import '../academics/child_record_view.dart';
import '../bus/bus_providers.dart';
import '../bus/family_bus_tab.dart';
import '../shell/dashboard_widgets.dart';
import 'student_homework_screen.dart';
import 'student_providers.dart';
import 'student_ui.dart';

/// The student's own bus view, read once for the Today screen's bus row.
final _myBusProvider = FutureProvider<FamilyBusView>(
  (ref) => ref.watch(busApiProvider).myBus(),
);

/// Student "Today" tab, in the Parent app's look: the still teal top with the date, "Hi Lina" and
/// what is on now; the panel slides over it. Its signature stays the notebook card (the class on
/// now with a countdown, over a bar of the day's classes); then the next exam and the day's tiles.
class StudentDashboardTab extends ConsumerWidget {
  const StudentDashboardTab({
    super.key,
    this.onOpenHomework,
    this.onOpenTimetable,
    this.onOpenGrades,
    this.onOpenStudy,
  });

  final VoidCallback? onOpenHomework;
  final VoidCallback? onOpenTimetable;
  final VoidCallback? onOpenGrades;
  final VoidCallback? onOpenStudy;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(stringsProvider);
    final lang = ref.watch(formatsProvider).lang;
    final dashAsync = ref.watch(studentDashboardProvider);
    final dash = dashAsync.valueOrNull;
    final name = lang == 'ar'
        ? (dash?.firstNameAr ?? dash?.firstNameEn)
        : dash?.firstNameEn;
    final upcoming = upcomingExams(
      ref.watch(examSchedulesProvider).valueOrNull ?? const [],
    );

    Future<void> refresh() async {
      ref
        ..invalidate(studentDashboardProvider)
        ..invalidate(studentTimetableWeekProvider)
        ..invalidate(studentHomeworkProvider)
        ..invalidate(studentGradeReportProvider)
        ..invalidate(badgesProvider)
        ..invalidate(examSchedulesProvider)
        ..invalidate(_myBusProvider);
      await ref.read(studentDashboardProvider.future);
    }

    return StudentTealPage(
      eyebrow: DateFormat.MMMMEEEEd(lang).format(DateTime.now()),
      title: name == null || name.isEmpty
          ? s.t('student.tab.today')
          : s.f('student.home.hi', {'name': name}),
      chip: const _ClassChip(),
      onRefresh: refresh,
      slivers: [
        SliverToBoxAdapter(
          child: _NotebookCard(onOpenTimetable: onOpenTimetable),
        ),
        if (upcoming.isNotEmpty)
          SliverToBoxAdapter(
            child: Padding(
              padding: const EdgeInsets.only(top: AppSpace.md),
              child: NextExamCard(
                next: upcoming.first,
                left: upcoming.length,
                onSeeAll: onOpenStudy,
              ),
            ),
          ),
        SliverToBoxAdapter(
          child: dashAsync.when(
            loading: () => const SizedBox(height: 120),
            error: (e, _) => Padding(
              padding: const EdgeInsets.all(AppSpace.screen),
              child: AsyncSection(
                loading: false,
                error: e,
                onRetry: () => ref.invalidate(studentDashboardProvider),
                child: const SizedBox(),
              ),
            ),
            data: (dash) => _TodayTiles(
              dash: dash,
              onOpenHomework: onOpenHomework,
              onOpenGrades: onOpenGrades,
            ),
          ),
        ),
      ],
    );
  }
}

/// The chip on the top: the class on now, the break, the next class, or that the day is over.
class _ClassChip extends ConsumerWidget {
  const _ClassChip();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(stringsProvider);
    final week = ref.watch(studentTimetableWeekProvider).valueOrNull;
    if (week == null) return const SizedBox(height: 32);
    final now = DateTime.now();
    final nowMin = now.hour * 60 + now.minute;
    final key = _apiDays[now.weekday - 1];
    final today =
        week.classes.where((e) => studentDayKey(e.dayOfWeek) == key).toList()
          ..sort((a, b) => a.classNumber.compareTo(b.classNumber));
    if (today.isEmpty) {
      return StudentStatusChip(text: s.t('student.home.chipNone'));
    }
    for (var i = 0; i < today.length; i++) {
      final start = _minutes(today[i].startTime) ?? 0;
      final end = _minutes(today[i].endTime) ?? 0;
      if (nowMin >= start && nowMin < end) {
        return StudentStatusChip(
          live: true,
          text: s.f('student.home.chipNow', {'subject': today[i].subject}),
        );
      }
      if (nowMin < start) {
        return StudentStatusChip(
          text: i == 0
              ? s.f('student.home.chipNext', {
                  'subject': today[i].subject,
                  'time': '\u2066${today[i].startTime}\u2069',
                })
              : s.f('student.home.chipBreak', {'subject': today[i].subject}),
        );
      }
    }
    return StudentStatusChip(text: s.t('student.home.chipDone'));
  }
}

// Today tiles ------------------------------------------------------------------------------

/// System-like colours for the tile labels, light and dark (the Parent app's set).
abstract final class _TileColors {
  static Color blue(bool dark) =>
      dark ? const Color(0xFF409CFF) : const Color(0xFF0062CE);
  static Color purple(bool dark) =>
      dark ? const Color(0xFFDA8FFF) : const Color(0xFF8944AB);
  static Color orange(bool dark) =>
      dark ? const Color(0xFFFF9F0A) : const Color(0xFFC93400);
  static Color red(bool dark) =>
      dark ? const Color(0xFFFF6961) : const Color(0xFFD70015);
  static Color teal(bool dark) =>
      dark ? const Color(0xFF6FD0DC) : const Color(0xFF0A5662);
}

class _TodayTiles extends ConsumerWidget {
  const _TodayTiles({
    required this.dash,
    this.onOpenHomework,
    this.onOpenGrades,
  });

  final StudentDashboard dash;
  final VoidCallback? onOpenHomework;
  final VoidCallback? onOpenGrades;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(stringsProvider);
    final f = ref.watch(formatsProvider);
    final dark = Theme.of(context).brightness == Brightness.dark;
    final grades = ref.watch(studentGradeReportProvider).valueOrNull;
    final badges = ref.watch(badgesProvider).valueOrNull;
    final homework = [...?ref.watch(studentHomeworkProvider).valueOrNull]
      ..sort((a, b) => a.dueDate.compareTo(b.dueDate));
    final bus = ref.watch(_myBusProvider).valueOrNull;
    void open(Widget screen) => Navigator.of(
      context,
    ).push(MaterialPageRoute<void>(builder: (_) => screen));

    final tiles = <Widget>[
      _InfoTile(
        icon: Icons.menu_book,
        color: _TileColors.blue(dark),
        label: s.t('student.home.homework'),
        value: f.number(homework.length),
        unit: homework.isEmpty ? null : s.t('student.home.due'),
        sub: homework.isEmpty
            ? s.t('student.home.noHw')
            : s.f('student.home.nextHw', {'title': homework.first.title}),
        onTap: onOpenHomework,
      ),
      _InfoTile(
        icon: Icons.star_rounded,
        color: _TileColors.purple(dark),
        label: s.t('student.home.grades'),
        value: grades == null ? '—' : f.number(grades.overallPercent.round()),
        unit: grades == null ? null : '%',
        footer: grades == null || grades.subjects.isEmpty
            ? null
            : _Spark(
                values: [
                  for (final x in grades.subjects.take(6)) x.averagePercent,
                ],
                color: _TileColors.purple(dark),
              ),
        onTap: onOpenGrades,
      ),
      _InfoTile(
        icon: Icons.emoji_events,
        color: StudentWarm.text(context),
        label: s.t('student.home.badges'),
        value: f.number(badges?.length ?? dash.achievementCount),
        footer: badges == null || badges.isEmpty
            ? null
            : Row(
                children: [
                  for (final b in badges.take(4)) ...[
                    BadgeMedal(badge: b, size: 24),
                    const SizedBox(width: 4),
                  ],
                ],
              ),
        onTap: () => open(const BadgesScreen()),
      ),
      _InfoTile(
        icon: Icons.bolt,
        color: _TileColors.teal(dark),
        label: s.f('student.home.level', {'n': f.number(dash.level)}),
        value: f.number(dash.totalPoints),
        unit: s.t('student.home.points'),
      ),
      if (bus != null && bus.assigned)
        _InfoTile(
          icon: Icons.directions_bus,
          color: _TileColors.red(dark),
          label: s.t('student.home.bus'),
          trailing: bus.round2Time ?? bus.round1Time,
          value: bus.buses.isEmpty ? s.t('bus.tab') : bus.buses.first.name,
          sub: (bus.round2Time ?? bus.round1Time) == null
              ? bus.stop?.name
              : s.f('student.home.busHomeAt', {
                  'time': (bus.round2Time ?? bus.round1Time)!,
                }),
          onTap: () => open(
            Scaffold(
              appBar: AppBar(title: Text(s.t('bus.tab'))),
              body: FamilyBusTab(
                active: true,
                loaderKey: 'me',
                loader: (api) => api.myBus(),
              ),
            ),
          ),
        ),
    ];

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        StudentSectionTitle(title: s.t('student.home.today')),
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: AppSpace.lg),
          child: Column(
            children: [
              for (var i = 0; i < tiles.length; i += 2) ...[
                if (i > 0) const SizedBox(height: 10),
                IntrinsicHeight(
                  child: Row(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      Expanded(child: tiles[i]),
                      const SizedBox(width: 10),
                      Expanded(
                        child: i + 1 < tiles.length
                            ? tiles[i + 1]
                            : const SizedBox(),
                      ),
                    ],
                  ),
                ),
              ],
            ],
          ),
        ),
      ],
    );
  }
}

/// A Today tile: a coloured icon and label on top (with a small note and a chevron when it
/// opens something), a large figure, and a line or picture under it.
class _InfoTile extends StatelessWidget {
  const _InfoTile({
    required this.icon,
    required this.color,
    required this.label,
    required this.value,
    this.trailing,
    this.unit,
    this.sub,
    this.footer,
    this.onTap,
  });

  final IconData icon;
  final Color color;
  final String label;
  final String value;
  final String? trailing;
  final String? unit;
  final String? sub;
  final Widget? footer;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final muted = theme.colorScheme.onSurfaceVariant;
    final rtl = Directionality.of(context) == TextDirection.rtl;
    final note = trailing;
    final unitText = unit;
    final line = sub;
    final extra = footer;
    return Material(
      color: studentPanelColor(context),
      borderRadius: BorderRadius.circular(18),
      clipBehavior: Clip.antiAlias,
      child: InkWell(
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.fromLTRB(14, 12, 14, 14),
          child: MergeSemantics(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    Icon(icon, size: 18, color: color),
                    const SizedBox(width: 6),
                    Expanded(
                      child: Text(
                        label,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: theme.textTheme.titleSmall?.copyWith(
                          color: color,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                    ),

                    if (note != null)
                      Text(
                        note,
                        textDirection: TextDirection.ltr,
                        style: theme.textTheme.bodySmall?.copyWith(
                          color: muted,
                        ),
                      ),
                    if (onTap != null)
                      Icon(
                        rtl ? Icons.chevron_left : Icons.chevron_right,
                        size: 16,
                        color: muted,
                      ),
                  ],
                ),
                const SizedBox(height: 14),
                const Spacer(),
                Text.rich(
                  TextSpan(
                    children: [
                      TextSpan(
                        text: value,
                        style: theme.textTheme.headlineSmall?.copyWith(
                          fontWeight: FontWeight.w700,
                          fontFeatures: const [FontFeature.tabularFigures()],
                        ),
                      ),
                      if (unitText != null)
                        TextSpan(
                          text: ' $unitText',
                          style: theme.textTheme.titleSmall?.copyWith(
                            color: muted,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                    ],
                  ),
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                ),
                if (line != null)
                  Text(
                    line,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: theme.textTheme.bodySmall?.copyWith(color: muted),
                  ),
                if (extra != null) ...[
                  const SizedBox(height: AppSpace.sm),
                  extra,
                ],
              ],
            ),
          ),
        ),
      ),
    );
  }
}

/// Small bars of the subject marks.
class _Spark extends StatelessWidget {
  const _Spark({required this.values, required this.color});

  final List<double> values;
  final Color color;

  @override
  Widget build(BuildContext context) {
    return ExcludeSemantics(
      child: SizedBox(
        height: 22,
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.end,
          children: [
            for (var i = 0; i < values.length; i++) ...[
              if (i > 0) const SizedBox(width: 4),
              Expanded(
                child: FractionallySizedBox(
                  heightFactor: (0.35 + 0.65 * (values[i].clamp(0, 100) / 100))
                      .toDouble(),
                  child: DecoratedBox(
                    decoration: BoxDecoration(
                      color: color.withValues(alpha: 0.85),
                      borderRadius: BorderRadius.circular(2),
                    ),
                  ),
                ),
              ),
            ],
          ],
        ),
      ),
    );
  }
}

// Notebook card: next class and a pencil along the day ----------------------------------------

/// The API's day names (Prisma DayOfWeek: SUN, MON, ...), indexed by DateTime.weekday - 1.
const _apiDays = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'];

/// Minutes since midnight of an "HH:mm" time, or null.
int? _minutes(String hhmm) {
  final parts = hhmm.split(':');
  if (parts.length < 2) return null;
  final h = int.tryParse(parts[0]);
  final m = int.tryParse(parts[1]);
  return h == null || m == null ? null : h * 60 + m;
}

/// The class card: what is on now (or next), a timer counting down to the end of the class
/// (or to the start of the next one), and a bar of the day's classes that fills as they pass.
class _NotebookCard extends ConsumerStatefulWidget {
  const _NotebookCard({this.onOpenTimetable});

  final VoidCallback? onOpenTimetable;

  @override
  ConsumerState<_NotebookCard> createState() => _NotebookCardState();
}

class _NotebookCardState extends ConsumerState<_NotebookCard> {
  Timer? _tick;

  @override
  void initState() {
    super.initState();
    // The countdown moves every second.
    _tick = Timer.periodic(const Duration(seconds: 1), (_) {
      if (mounted) setState(() {});
    });
  }

  @override
  void dispose() {
    _tick?.cancel();
    super.dispose();
  }

  /// "23:41", or "1:05:09" when an hour or more is left.
  static String _clock(int seconds) {
    final h = seconds ~/ 3600;
    final m = (seconds % 3600) ~/ 60;
    final s = seconds % 60;
    String two(int n) => n.toString().padLeft(2, '0');
    return h > 0 ? '$h:${two(m)}:${two(s)}' : '${two(m)}:${two(s)}';
  }

  @override
  Widget build(BuildContext context) {
    final s = ref.watch(stringsProvider);
    final f = ref.watch(formatsProvider);
    final theme = Theme.of(context);
    final colors = theme.colorScheme;
    final dark = theme.brightness == Brightness.dark;
    final entries = ref.watch(studentTimetableProvider).valueOrNull;
    final breaks =
        ref.watch(studentTimetableWeekProvider).valueOrNull?.breaks ?? const [];

    Widget card(List<Widget> children) => Padding(
      padding: const EdgeInsets.fromLTRB(
        AppSpace.lg,
        AppSpace.lg,
        AppSpace.lg,
        0,
      ),
      child: CustomPaint(
        painter: _PaperPainter(
          paper: dark
              ? colors.surfaceContainerHigh
              : Color.alphaBlend(
                  StudentWarm.light.withValues(alpha: 0.05),
                  colors.surface,
                ),
          rule: colors.outlineVariant.withValues(alpha: 0.6),
          margin: colors.error.withValues(alpha: 0.3),
          border: colors.outlineVariant,
          rtl: Directionality.of(context) == TextDirection.rtl,
        ),
        child: Padding(
          padding: const EdgeInsetsDirectional.fromSTEB(
            56,
            AppSpace.lg,
            AppSpace.lg,
            AppSpace.lg,
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: children,
          ),
        ),
      ),
    );

    if (entries == null) return card([const SizedBox(height: 150)]);

    // Today's classes; when today has none, or they are over, the next school day's.
    final now = DateTime.now();
    final nowSec = now.hour * 3600 + now.minute * 60 + now.second;
    var day = now;
    var classes = <TimetableEntry>[];
    for (var i = 0; i < 8; i++) {
      day = now.add(Duration(days: i));
      final name = _apiDays[day.weekday - 1];
      final list =
          entries.where((e) => studentDayKey(e.dayOfWeek) == name).toList()
            ..sort((a, b) => a.classNumber.compareTo(b.classNumber));
      final over =
          i == 0 &&
          list.isNotEmpty &&
          (_minutes(list.last.endTime) ?? 0) * 60 <= nowSec;
      if (list.isNotEmpty && !over) {
        classes = list;
        break;
      }
    }

    if (classes.isEmpty) {
      return card([
        Text(s.t('student.home.noClasses'), style: theme.textTheme.bodyLarge),
      ]);
    }

    final isToday = DateUtils.isSameDay(day, now);
    final starts = [for (final c in classes) (_minutes(c.startTime) ?? 0) * 60];
    final ends = [for (final c in classes) (_minutes(c.endTime) ?? 0) * 60];

    // The class to show, the line above it, and the countdown.
    var index = 0;
    var inClass = false;
    int? secondsLeft;
    final String eyebrow;
    if (!isToday) {
      eyebrow = s.f('student.home.firstOn', {
        'day': DateFormat.EEEE(f.lang).format(day),
        'time': classes.first.startTime,
      });
    } else {
      index = ends.indexWhere((end) => end > nowSec);
      if (index < 0) index = classes.length - 1;
      inClass = starts[index] <= nowSec;
      secondsLeft = (inClass ? ends[index] : starts[index]) - nowSec;
      // Between classes: the school's break or lunch, when it has set class times.
      TimetableBreak? gap;
      if (!inClass && index > 0) {
        final dayKey = _apiDays[day.weekday - 1];
        for (final b in breaks) {
          if (studentDayKey(b.dayOfWeek) == dayKey &&
              b.afterClassNumber == classes[index - 1].classNumber) {
            gap = b;
          }
        }
      }
      eyebrow = inClass
          ? s.f('student.home.nowClass', {
              'n': f.number(index + 1),
              'of': f.number(classes.length),
            })
          : index == 0
          ? s.t('student.home.firstClass')
          : gap != null
          ? s.f(
              gap.isLunch ? 'student.home.lunchNow' : 'student.home.breakNow',
              {'n': f.number(index + 1)},
            )
          : s.f('student.home.nextAfterBreak', {'n': f.number(index + 1)});
    }
    final current = classes[index];

    // How much of each class has passed: 1 done, 0 not started, in between for the one on now.
    final filled = [
      for (var i = 0; i < classes.length; i++)
        !isToday
            ? 0.0
            : ((nowSec - starts[i]) / math.max(1, ends[i] - starts[i])).clamp(
                0.0,
                1.0,
              ),
    ];

    final accent = dark ? colors.primaryFixedDim : colors.primary;
    final teacher = current.teacherName;
    // Kept left to right inside Arabic text (a left-to-right isolate).
    final times = '\u2066${current.startTime} – ${current.endTime}\u2069';
    final left = secondsLeft;
    return card([
      Text(
        eyebrow,
        style: theme.textTheme.labelLarge?.copyWith(
          color: accent,
          fontWeight: FontWeight.w600,
        ),
      ),
      const SizedBox(height: AppSpace.xxs),
      Row(
        crossAxisAlignment: CrossAxisAlignment.end,
        children: [
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  current.subject,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: theme.textTheme.headlineMedium?.copyWith(
                    fontWeight: FontWeight.w700,
                    color: accent,
                  ),
                ),
                Text(
                  teacher == null ? times : '$times · $teacher',
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: theme.textTheme.bodyLarge?.copyWith(
                    color: colors.onSurfaceVariant,
                  ),
                ),
              ],
            ),
          ),
          if (left != null) ...[
            const SizedBox(width: AppSpace.md),
            Semantics(
              liveRegion: false,
              label: inClass
                  ? s.t('student.home.leftLabel')
                  : s.t('student.home.startsLabel'),
              value: _clock(left),
              child: ExcludeSemantics(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.end,
                  children: [
                    Text(
                      _clock(left),
                      textDirection: TextDirection.ltr,
                      style: theme.textTheme.headlineMedium?.copyWith(
                        fontWeight: FontWeight.w700,
                        color: inClass
                            ? (dark ? StudentWarm.dark : StudentWarm.ink)
                            : colors.onSurface,
                        fontFeatures: const [FontFeature.tabularFigures()],
                      ),
                    ),
                    Text(
                      inClass
                          ? s.t('student.home.left')
                          : s.t('student.home.toStart'),
                      style: theme.textTheme.labelMedium?.copyWith(
                        color: colors.onSurfaceVariant,
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ],
        ],
      ),
      const SizedBox(height: AppSpace.lg),
      _ClassBar(
        filled: filled,
        labels: [for (final c in classes) c.subject],
        current: index,
      ),
      const SizedBox(height: AppSpace.md),
      Row(
        children: [
          Expanded(
            child: Text(
              s.f('student.home.classesCount', {
                'n': f.number(classes.length),
                'time': classes.last.endTime,
              }),
              style: theme.textTheme.bodyMedium?.copyWith(
                color: colors.onSurfaceVariant,
              ),
            ),
          ),
          FilledButton(
            onPressed: widget.onOpenTimetable,
            style: FilledButton.styleFrom(visualDensity: VisualDensity.compact),
            child: Text(s.t('student.tab.timetable')),
          ),
        ],
      ),
    ]);
  }
}

/// Ruled notebook paper with a margin line, in a rounded frame.
class _PaperPainter extends CustomPainter {
  _PaperPainter({
    required this.paper,
    required this.rule,
    required this.margin,
    required this.border,
    required this.rtl,
  });

  final Color paper;
  final Color rule;
  final Color margin;
  final Color border;
  final bool rtl;

  @override
  void paint(Canvas canvas, Size size) {
    final rrect = RRect.fromRectAndRadius(
      Offset.zero & size,
      const Radius.circular(AppRadius.hero),
    );
    canvas.save();
    canvas.clipRRect(rrect);
    canvas.drawRect(Offset.zero & size, Paint()..color = paper);
    final line = Paint()
      ..color = rule
      ..strokeWidth = 1;
    for (var y = 40.0; y < size.height; y += 28) {
      canvas.drawLine(Offset(0, y), Offset(size.width, y), line);
    }
    final x = rtl ? size.width - 42 : 42.0;
    canvas.drawLine(
      Offset(x, 0),
      Offset(x, size.height),
      Paint()
        ..color = margin
        ..strokeWidth = 1.5,
    );
    canvas.restore();
    canvas.drawRRect(
      rrect.deflate(0.5),
      Paint()
        ..color = border
        ..style = PaintingStyle.stroke,
    );
  }

  @override
  bool shouldRepaint(_PaperPainter old) =>
      old.paper != paper ||
      old.rule != rule ||
      old.margin != margin ||
      old.border != border ||
      old.rtl != rtl;
}

/// One segment per class of the day: full when the class is over, filling while it is on.
class _ClassBar extends StatelessWidget {
  const _ClassBar({
    required this.filled,
    required this.labels,
    required this.current,
  });

  final List<double> filled;
  final List<String> labels;
  final int current;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final colors = theme.colorScheme;
    final fill = theme.brightness == Brightness.dark
        ? StudentWarm.dark
        : StudentWarm.light;
    return ExcludeSemantics(
      child: Row(
        children: [
          for (var i = 0; i < labels.length; i++)
            Expanded(
              child: Padding(
                padding: const EdgeInsets.symmetric(horizontal: 2),
                child: Column(
                  children: [
                    ClipRRect(
                      borderRadius: BorderRadius.circular(4),
                      child: SizedBox(
                        height: 8,
                        width: double.infinity,
                        child: Stack(
                          children: [
                            Positioned.fill(
                              child: ColoredBox(color: colors.outlineVariant),
                            ),
                            FractionallySizedBox(
                              alignment: AlignmentDirectional.centerStart,
                              widthFactor: filled[i],
                              heightFactor: 1,
                              child: ColoredBox(color: fill),
                            ),
                          ],
                        ),
                      ),
                    ),
                    const SizedBox(height: AppSpace.sm),
                    Text(
                      '${i + 1}',
                      style: theme.textTheme.labelMedium?.copyWith(
                        fontWeight: FontWeight.w700,
                        color: i == current
                            ? colors.onSurface
                            : colors.onSurfaceVariant,
                      ),
                    ),
                    Text(
                      labels[i],
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: theme.textTheme.labelSmall?.copyWith(
                        color: colors.onSurfaceVariant,
                      ),
                    ),
                  ],
                ),
              ),
            ),
        ],
      ),
    );
  }
}
