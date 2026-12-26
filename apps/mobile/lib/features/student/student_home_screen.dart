import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:intl/intl.dart' hide TextDirection;

import '../../core/theme/tokens.dart';
import '../../data/bus/bus_api.dart';
import '../../data/student/student_api.dart';
import '../../l10n/formats.dart';
import '../../l10n/strings.dart';
import '../bus/bus_providers.dart';
import '../bus/family_bus_tab.dart';
import '../communication/messages_screen.dart';
import '../settings/app_lock_widgets.dart';
import '../settings/locale_toggle.dart';
import '../shell/dashboard_widgets.dart';
import 'student_providers.dart';

/// The student's own bus view, read once for the Today screen's bus row.
final _myBusProvider = FutureProvider<FamilyBusView>((ref) => ref.watch(busApiProvider).myBus());

/// Student "Today" tab. Its signature is the notebook card: the next class, and a pencil
/// that writes its way along the day's classes as the day goes on (the Student app icon is a
/// pencil). Below it: homework, progress and the bus. It owns its header, so [StudentShell]
/// shows no app bar on this tab.
class StudentDashboardTab extends ConsumerWidget {
  const StudentDashboardTab({super.key, this.onOpenHomework, this.onOpenTimetable});

  /// Switches the app to the Homework tab.
  final VoidCallback? onOpenHomework;

  /// Switches the app to the Timetable tab.
  final VoidCallback? onOpenTimetable;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final dashAsync = ref.watch(studentDashboardProvider);
    final bottom = MediaQuery.paddingOf(context).bottom;

    Future<void> refresh() async {
      ref
        ..invalidate(studentDashboardProvider)
        ..invalidate(studentTimetableProvider)
        ..invalidate(studentHomeworkProvider)
        ..invalidate(studentGradeReportProvider)
        ..invalidate(_myBusProvider);
      await ref.read(studentDashboardProvider.future);
    }

    return RefreshIndicator.adaptive(
      onRefresh: refresh,
      child: CustomScrollView(
        slivers: [
          SliverSafeArea(
            bottom: false,
            sliver: SliverToBoxAdapter(child: _Header(dash: dashAsync.valueOrNull)),
          ),
          SliverToBoxAdapter(child: _NotebookCard(onOpenTimetable: onOpenTimetable)),
          _HomeworkSection(onOpenHomework: onOpenHomework),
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
              data: (dash) => _ProgressSection(dash: dash),
            ),
          ),
          const SliverToBoxAdapter(child: _BusRow()),
          SliverPadding(padding: EdgeInsets.only(bottom: bottom + AppSpace.xxl)),
        ],
      ),
    );
  }
}

// Header -------------------------------------------------------------------------------------

class _Header extends ConsumerWidget {
  const _Header({required this.dash});

  final StudentDashboard? dash;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(stringsProvider);
    final lang = ref.watch(formatsProvider).lang;
    final theme = Theme.of(context);
    final name = lang == 'ar' ? (dash?.firstNameAr ?? dash?.firstNameEn) : dash?.firstNameEn;
    return Padding(
      padding: const EdgeInsetsDirectional.fromSTEB(AppSpace.screen, AppSpace.sm, AppSpace.sm, 0),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  DateFormat.MMMMEEEEd(lang).format(DateTime.now()),
                  style: theme.textTheme.labelLarge?.copyWith(color: theme.colorScheme.onSurfaceVariant),
                ),
                const SizedBox(height: AppSpace.xxs),
                Text(
                  name == null || name.isEmpty
                      ? s.t('student.tab.today')
                      : s.f('student.home.hi', {'name': name}),
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: theme.textTheme.headlineLarge?.copyWith(fontWeight: FontWeight.w700),
                ),
              ],
            ),
          ),
          const MessagesBellButton(),
          const LocaleToggleButton(),
          const AccountMenuButton(),
        ],
      ),
    );
  }
}

// Notebook card: next class and a pencil along the day ----------------------------------------

const _apiDays = ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY', 'SUNDAY'];

/// Minutes since midnight of an "HH:mm" time, or null.
int? _minutes(String hhmm) {
  final parts = hhmm.split(':');
  if (parts.length < 2) return null;
  final h = int.tryParse(parts[0]);
  final m = int.tryParse(parts[1]);
  return h == null || m == null ? null : h * 60 + m;
}

class _NotebookCard extends ConsumerWidget {
  const _NotebookCard({this.onOpenTimetable});

  final VoidCallback? onOpenTimetable;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(stringsProvider);
    final f = ref.watch(formatsProvider);
    final theme = Theme.of(context);
    final colors = theme.colorScheme;
    final dark = theme.brightness == Brightness.dark;
    final entries = ref.watch(studentTimetableProvider).valueOrNull;

    Widget card(List<Widget> children) => Padding(
          padding: const EdgeInsets.fromLTRB(AppSpace.lg, AppSpace.lg, AppSpace.lg, 0),
          child: CustomPaint(
            painter: _PaperPainter(
              paper: dark
                  ? colors.surfaceContainerHigh
                  : Color.alphaBlend(_Pencil.wood.withValues(alpha: 0.05), colors.surface),
              rule: colors.outlineVariant.withValues(alpha: 0.6),
              margin: colors.error.withValues(alpha: 0.3),
              border: colors.outlineVariant,
              rtl: Directionality.of(context) == TextDirection.rtl,
            ),
            child: Padding(
              padding: const EdgeInsetsDirectional.fromSTEB(56, AppSpace.lg, AppSpace.lg, AppSpace.lg),
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: children),
            ),
          ),
        );

    if (entries == null) return card([const SizedBox(height: 150)]);

    // Today's classes; when today has none, or they are over, the next school day's.
    final now = DateTime.now();
    final nowMin = now.hour * 60 + now.minute;
    var day = now;
    var classes = <TimetableEntry>[];
    for (var i = 0; i < 8; i++) {
      day = now.add(Duration(days: i));
      final name = _apiDays[day.weekday - 1];
      final list = entries.where((e) => e.dayOfWeek.toUpperCase() == name).toList()
        ..sort((a, b) => a.classNumber.compareTo(b.classNumber));
      final over = i == 0 && list.isNotEmpty && (_minutes(list.last.endTime) ?? 0) <= nowMin;
      if (list.isNotEmpty && !over) {
        classes = list;
        break;
      }
    }

    if (classes.isEmpty) {
      return card([Text(s.t('student.home.noClasses'), style: theme.textTheme.bodyLarge)]);
    }

    final isToday = DateUtils.isSameDay(day, now);
    final starts = [for (final c in classes) _minutes(c.startTime) ?? 0];
    final ends = [for (final c in classes) _minutes(c.endTime) ?? 0];

    // Which class to show, and the line above it.
    var index = 0;
    final String eyebrow;
    if (!isToday) {
      eyebrow = s.f('student.home.firstOn', {
        'day': DateFormat.EEEE(f.lang).format(day),
        'time': classes.first.startTime,
      });
    } else {
      index = ends.indexWhere((end) => end > nowMin);
      if (index < 0) index = classes.length - 1;
      final start = starts[index];
      if (start <= nowMin) {
        eyebrow = s.f('student.home.now', {'time': classes[index].endTime});
      } else if (start - nowMin <= 60) {
        eyebrow = s.f('student.home.startsIn', {'n': f.number(start - nowMin)});
      } else {
        eyebrow = s.f('student.home.startsAt', {'time': classes[index].startTime});
      }
    }
    final current = classes[index];

    // How far the pencil has written along the day: 0 before the first class, 1 after the last.
    final dayStart = starts.first;
    final dayEnd = ends.last;
    final progress = !isToday || dayEnd <= dayStart
        ? 0.0
        : ((nowMin - dayStart) / (dayEnd - dayStart)).clamp(0.0, 1.0);

    final accent = dark ? colors.primaryFixedDim : colors.primary;
    final teacher = current.teacherName;
    // Kept left to right inside Arabic text (a left-to-right isolate).
    final times = '\u2066${current.startTime} – ${current.endTime}\u2069';
    return card([
      Text(eyebrow, style: theme.textTheme.labelLarge?.copyWith(color: accent, fontWeight: FontWeight.w600)),
      const SizedBox(height: AppSpace.xxs),
      Text(
        current.subject,
        maxLines: 1,
        overflow: TextOverflow.ellipsis,
        style: theme.textTheme.headlineMedium?.copyWith(fontWeight: FontWeight.w700, color: accent),
      ),
      Text(
        teacher == null ? times : '$times · $teacher',
        style: theme.textTheme.bodyLarge?.copyWith(color: colors.onSurfaceVariant),
      ),
      const SizedBox(height: AppSpace.lg),
      _PencilTrack(progress: progress, labels: [for (final c in classes) c.subject], current: index),
      const SizedBox(height: AppSpace.md),
      Row(
        children: [
          Expanded(
            child: Text(
              s.f('student.home.classesCount', {'n': f.number(classes.length), 'time': classes.last.endTime}),
              style: theme.textTheme.bodyMedium?.copyWith(color: colors.onSurfaceVariant),
            ),
          ),
          FilledButton(
            onPressed: onOpenTimetable,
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
    final rrect = RRect.fromRectAndRadius(Offset.zero & size, const Radius.circular(AppRadius.hero));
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
      old.paper != paper || old.rule != rule || old.margin != margin || old.border != border || old.rtl != rtl;
}

/// The pencil's colours, from the Student app icon.
abstract final class _Pencil {
  static const wood = Color(0xFFE29020); // platform school palette `accent-warm` (light)
  static const body = Color(0xFFFFBB71); // platform school palette `accent-warm` (dark)
  static const tip = Color(0xFFF4D7A6);
  static const lead = Color(0xFF3A3A3A);
  static const band = Color(0xFFC9CDD2);
  static const eraser = Color(0xFFF28BA8);
  static const ink = Color(0xFF8A5A00); // text on the warm chip in light mode
}

/// The day's classes on a line, with a pencil that has written up to [progress].
class _PencilTrack extends StatelessWidget {
  const _PencilTrack({required this.progress, required this.labels, required this.current});

  final double progress;
  final List<String> labels;
  final int current;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final colors = theme.colorScheme;
    final reduce = MediaQuery.disableAnimationsOf(context);
    return Column(
      children: [
        TweenAnimationBuilder<double>(
          tween: Tween(begin: 0, end: progress),
          duration: reduce ? Duration.zero : const Duration(milliseconds: 900),
          curve: Curves.easeOutCubic,
          builder: (context, value, _) => CustomPaint(
            size: const Size.fromHeight(30),
            painter: _TrackPainter(
              progress: value,
              track: colors.outlineVariant,
              rtl: Directionality.of(context) == TextDirection.rtl,
            ),
          ),
        ),
        const SizedBox(height: AppSpace.xs),
        Row(
          children: [
            for (var i = 0; i < labels.length; i++)
              Expanded(
                child: Column(
                  children: [
                    Text(
                      '${i + 1}',
                      style: theme.textTheme.labelMedium?.copyWith(
                        fontWeight: FontWeight.w700,
                        color: i == current ? colors.onSurface : colors.onSurfaceVariant,
                      ),
                    ),
                    Text(
                      labels[i],
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: theme.textTheme.labelSmall?.copyWith(color: colors.onSurfaceVariant),
                    ),
                  ],
                ),
              ),
          ],
        ),
      ],
    );
  }
}

class _TrackPainter extends CustomPainter {
  _TrackPainter({required this.progress, required this.track, required this.rtl});

  final double progress;
  final Color track;
  final bool rtl;

  @override
  void paint(Canvas canvas, Size size) {
    final y = size.height / 2;
    const inset = 14.0;
    final w = size.width - inset * 2;
    double xAt(double t) => rtl ? size.width - inset - w * t : inset + w * t;

    final base = Paint()
      ..color = track
      ..strokeWidth = 6
      ..strokeCap = StrokeCap.round;
    canvas.drawLine(Offset(xAt(0), y), Offset(xAt(1), y), base);
    if (progress > 0) {
      canvas.drawLine(Offset(xAt(0), y), Offset(xAt(progress), y), base..color = _Pencil.wood);
    }

    // The pencil, its tip at the written end, tilted a little the way a hand holds it.
    canvas.save();
    canvas.translate(xAt(progress), y);
    if (rtl) canvas.scale(-1, 1);
    canvas.rotate(-math.pi / 22);
    final p = Paint();
    canvas.drawPath(Path()..moveTo(0, 0)..lineTo(11, -6)..lineTo(11, 6)..close(), p..color = _Pencil.tip);
    canvas.drawPath(Path()..moveTo(0, 0)..lineTo(4, -2.2)..lineTo(4, 2.2)..close(), p..color = _Pencil.lead);
    canvas.drawRect(const Rect.fromLTWH(11, -6, 32, 12), p..color = _Pencil.body);
    canvas.drawRect(const Rect.fromLTWH(11, -1.5, 32, 3), p..color = _Pencil.wood);
    canvas.drawRect(const Rect.fromLTWH(43, -6, 5, 12), p..color = _Pencil.band);
    canvas.drawRRect(
      RRect.fromRectAndCorners(
        const Rect.fromLTWH(48, -6, 8, 12),
        topRight: const Radius.circular(4),
        bottomRight: const Radius.circular(4),
      ),
      p..color = _Pencil.eraser,
    );
    canvas.restore();
  }

  @override
  bool shouldRepaint(_TrackPainter old) => old.progress != progress || old.track != track || old.rtl != rtl;
}

// Shared pieces ------------------------------------------------------------------------------

class _SectionTitle extends StatelessWidget {
  const _SectionTitle({required this.title, this.action, this.onAction});

  final String title;
  final String? action;
  final VoidCallback? onAction;

  @override
  Widget build(BuildContext context) {
    final label = action;
    return Padding(
      padding: const EdgeInsetsDirectional.fromSTEB(AppSpace.screen, AppSpace.xl, AppSpace.sm, AppSpace.xs),
      child: Row(
        children: [
          Expanded(
            child: Text(
              title,
              style: Theme.of(context).textTheme.titleLarge?.copyWith(fontWeight: FontWeight.w700),
            ),
          ),
          if (label != null) TextButton(onPressed: onAction, child: Text(label)),
        ],
      ),
    );
  }
}

/// A grouped panel: the surface colour, a hairline edge and a large radius.
class _Panel extends StatelessWidget {
  const _Panel({required this.child});

  final Widget child;

  @override
  Widget build(BuildContext context) {
    final colors = Theme.of(context).colorScheme;
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: AppSpace.lg),
      child: Material(
        color: Theme.of(context).brightness == Brightness.dark ? colors.surfaceContainerHigh : colors.surface,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(AppRadius.lg),
          side: BorderSide(color: colors.outlineVariant),
        ),
        clipBehavior: Clip.antiAlias,
        child: child,
      ),
    );
  }
}

// Homework -----------------------------------------------------------------------------------

class _HomeworkSection extends ConsumerWidget {
  const _HomeworkSection({this.onOpenHomework});

  final VoidCallback? onOpenHomework;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(stringsProvider);
    final f = ref.watch(formatsProvider);
    final items = ref.watch(studentHomeworkProvider).valueOrNull;
    if (items == null) return const SliverToBoxAdapter(child: SizedBox());
    final sorted = [...items]..sort((a, b) => a.dueDate.compareTo(b.dueDate));
    final shown = sorted.take(3).toList();
    return SliverToBoxAdapter(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          _SectionTitle(
            title: s.t('student.home.homework'),
            action: items.isEmpty ? null : s.f('student.home.seeAll', {'n': f.number(items.length)}),
            onAction: onOpenHomework,
          ),
          _Panel(
            child: shown.isEmpty
                ? Padding(
                    padding: const EdgeInsets.all(AppSpace.lg),
                    child: Text(s.t('student.home.allDone')),
                  )
                : Column(
                    children: [
                      for (var i = 0; i < shown.length; i++) ...[
                        if (i > 0) const Divider(height: 1, indent: 54),
                        _HomeworkRow(item: shown[i], onTap: onOpenHomework),
                      ],
                    ],
                  ),
          ),
        ],
      ),
    );
  }
}

class _HomeworkRow extends ConsumerWidget {
  const _HomeworkRow({required this.item, this.onTap});

  final HomeworkItem item;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(stringsProvider);
    final lang = ref.watch(formatsProvider).lang;
    final theme = Theme.of(context);
    final colors = theme.colorScheme;
    final dark = theme.brightness == Brightness.dark;
    final accent = dark ? colors.primaryFixedDim : colors.primary;
    final due = DateTime.tryParse(item.dueDate);
    final days =
        due == null ? null : DateUtils.dateOnly(due).difference(DateUtils.dateOnly(DateTime.now())).inDays;
    final (label, urgent) = switch (days) {
      null => (item.dueDate, false),
      < 0 => (s.t('student.home.late'), true),
      0 => (s.t('student.home.dueToday'), true),
      1 => (s.t('student.home.dueTomorrow'), false),
      < 7 => (DateFormat.E(lang).format(due!), false),
      _ => (DateFormat.MMMd(lang).format(due!), false),
    };
    final description = item.description;
    final subtitle =
        description == null || description.isEmpty ? item.subject : '${item.subject} · $description';
    return InkWell(
      onTap: onTap,
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: AppSpace.lg, vertical: AppSpace.md),
        child: Row(
          children: [
            // The subject's first letter, like the label on an exercise book.
            Container(
              width: 26,
              height: 26,
              alignment: Alignment.center,
              decoration: BoxDecoration(
                border: Border.all(color: accent, width: 2),
                borderRadius: BorderRadius.circular(AppRadius.sm),
              ),
              child: Text(
                item.subject.characters.first,
                style: theme.textTheme.labelMedium?.copyWith(fontWeight: FontWeight.w700, color: accent),
              ),
            ),
            const SizedBox(width: AppSpace.md),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    item.title,
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                    style: theme.textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w600),
                  ),
                  Text(
                    subtitle,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: theme.textTheme.bodyMedium?.copyWith(color: colors.onSurfaceVariant),
                  ),
                ],
              ),
            ),
            const SizedBox(width: AppSpace.sm),
            DecoratedBox(
              decoration: BoxDecoration(
                color: urgent ? _Pencil.body.withValues(alpha: dark ? 0.22 : 0.4) : colors.primaryContainer,
                borderRadius: BorderRadius.circular(999),
              ),
              child: Padding(
                padding: const EdgeInsets.symmetric(horizontal: AppSpace.md, vertical: AppSpace.xs),
                child: Text(
                  label,
                  style: theme.textTheme.labelLarge?.copyWith(
                    fontWeight: FontWeight.w700,
                    color: urgent ? (dark ? _Pencil.body : _Pencil.ink) : colors.onPrimaryContainer,
                  ),
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

// Progress -----------------------------------------------------------------------------------

class _ProgressSection extends ConsumerWidget {
  const _ProgressSection({required this.dash});

  final StudentDashboard dash;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(stringsProvider);
    final f = ref.watch(formatsProvider);
    final grades = ref.watch(studentGradeReportProvider).valueOrNull;
    final counts = dash.attendanceLast30Days;
    final rate = attendanceRate(counts);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        _SectionTitle(title: s.t('student.home.progress')),
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: AppSpace.lg),
          child: Column(
            children: [
              IntrinsicHeight(
                child: Row(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Expanded(
                      child: _Tile(
                        label: s.t('student.home.streak'),
                        value: s.f('student.home.days', {'n': f.number(dash.currentStreak)}),
                        footer: _StreakPips(days: dash.currentStreak),
                      ),
                    ),
                    const SizedBox(width: AppSpace.sm),
                    Expanded(
                      child: _Tile(
                        label: s.t('student.home.attendance'),
                        value: rate == null ? '—' : '${f.number(rate)}%',
                        footer: _AttendanceBar(counts: counts),
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: AppSpace.sm),
              Row(
                children: [
                  Expanded(
                    child: _Tile(
                      label: s.f('student.home.level', {'n': f.number(dash.level)}),
                      value: f.number(dash.totalPoints),
                      unit: s.t('student.home.points'),
                    ),
                  ),
                  const SizedBox(width: AppSpace.sm),
                  Expanded(
                    child: _Tile(
                      label: s.t('student.home.grades'),
                      value: grades == null ? '—' : '${f.number(grades.overallPercent.round())}%',
                      unit: grades == null ? null : s.t('student.home.overall'),
                    ),
                  ),
                ],
              ),
            ],
          ),
        ),
      ],
    );
  }
}

class _Tile extends StatelessWidget {
  const _Tile({required this.label, required this.value, this.unit, this.footer});

  final String label;
  final String value;
  final String? unit;
  final Widget? footer;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final colors = theme.colorScheme;
    final unitText = unit;
    final footerWidget = footer;
    return DecoratedBox(
      decoration: BoxDecoration(
        color: theme.brightness == Brightness.dark ? colors.surfaceContainerHigh : colors.surface,
        borderRadius: BorderRadius.circular(AppRadius.lg),
        border: Border.all(color: colors.outlineVariant),
      ),
      child: Padding(
        padding: const EdgeInsets.all(AppSpace.md + 2),
        child: MergeSemantics(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                label,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: theme.textTheme.bodySmall?.copyWith(color: colors.onSurfaceVariant),
              ),
              const SizedBox(height: AppSpace.xs),
              Text.rich(
                TextSpan(children: [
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
                      style: theme.textTheme.bodyMedium?.copyWith(color: colors.onSurfaceVariant),
                    ),
                ]),
              ),
              if (footerWidget != null) ...[
                const SizedBox(height: AppSpace.md),
                footerWidget,
              ],
            ],
          ),
        ),
      ),
    );
  }
}

/// Seven pips, filled for the days of the current streak.
class _StreakPips extends StatelessWidget {
  const _StreakPips({required this.days});

  final int days;

  @override
  Widget build(BuildContext context) {
    final off = Theme.of(context).colorScheme.outlineVariant;
    return ExcludeSemantics(
      child: Row(
        children: [
          for (var i = 0; i < 7; i++) ...[
            if (i > 0) const SizedBox(width: 4),
            Expanded(
              child: Container(
                height: 8,
                decoration: BoxDecoration(
                  color: i < math.min(days, 7) ? _Pencil.wood : off,
                  borderRadius: BorderRadius.circular(4),
                ),
              ),
            ),
          ],
        ],
      ),
    );
  }
}

/// Present, late and absent days of the last 30, as one split bar.
class _AttendanceBar extends StatelessWidget {
  const _AttendanceBar({required this.counts});

  final Map<String, int> counts;

  @override
  Widget build(BuildContext context) {
    final colors = Theme.of(context).colorScheme;
    final present = counts['PRESENT'] ?? 0;
    final late = counts['LATE'] ?? 0;
    final absent = (counts['ABSENT'] ?? 0) + (counts['EXCUSED'] ?? 0);
    if (present + late + absent == 0) return const SizedBox(height: 8);
    Widget part(int flex, Color color) => flex == 0
        ? const SizedBox.shrink()
        : Expanded(
            flex: flex,
            child: Padding(
              padding: const EdgeInsetsDirectional.only(end: 3),
              child: Container(
                height: 8,
                decoration: BoxDecoration(color: color, borderRadius: BorderRadius.circular(4)),
              ),
            ),
          );
    return ExcludeSemantics(
      child: Row(children: [
        part(present, _Pencil.wood),
        part(late, _Pencil.body.withValues(alpha: 0.6)),
        part(absent, colors.error),
      ]),
    );
  }
}

// Bus ----------------------------------------------------------------------------------------

class _BusRow extends ConsumerWidget {
  const _BusRow();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(stringsProvider);
    final view = ref.watch(_myBusProvider).valueOrNull;
    if (view == null || !view.assigned) return const SizedBox();
    final theme = Theme.of(context);
    final colors = theme.colorScheme;
    final busName = view.buses.isEmpty ? s.t('bus.tab') : view.buses.first.name;
    final time = view.round2Time ?? view.round1Time;
    final stop = view.stop?.name;
    return Padding(
      padding: const EdgeInsets.only(top: AppSpace.md),
      child: _Panel(
        child: ListTile(
          contentPadding: const EdgeInsets.symmetric(horizontal: AppSpace.lg, vertical: AppSpace.xs),
          leading: Container(
            width: 42,
            height: 42,
            decoration: BoxDecoration(
              color: colors.primaryContainer,
              borderRadius: BorderRadius.circular(AppRadius.md),
            ),
            child: Icon(Icons.directions_bus_outlined, color: colors.onPrimaryContainer),
          ),
          title: Text(
            time == null ? busName : s.f('student.home.busHome', {'bus': busName, 'time': time}),
            style: theme.textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w600),
          ),
          subtitle: stop == null ? null : Text(s.f('student.home.busFrom', {'stop': stop})),
          trailing: Icon(Icons.chevron_right, color: colors.onSurfaceVariant),
          onTap: () => Navigator.of(context).push(
            MaterialPageRoute<void>(
              builder: (_) => Scaffold(
                appBar: AppBar(title: Text(s.t('bus.tab'))),
                body: FamilyBusTab(active: true, loaderKey: 'me', loader: (api) => api.myBus()),
              ),
            ),
          ),
        ),
      ),
    );
  }
}
