import 'dart:async';

import 'package:flutter/cupertino.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:intl/intl.dart' hide TextDirection;

import '../../core/theme/tokens.dart';
import '../../data/student/student_api.dart';
import '../../l10n/formats.dart';
import '../../l10n/strings.dart';
import 'student_providers.dart';
import 'student_ui.dart';

const _weekOrder = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];

/// Indexed by DateTime.weekday - 1.
const _isoDays = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'];

int? _minutes(String hhmm) {
  final parts = hhmm.split(':');
  if (parts.length < 2) return null;
  final h = int.tryParse(parts[0]);
  final m = int.tryParse(parts[1]);
  return h == null || m == null ? null : h * 60 + m;
}

/// The weekly timetable: a strip of school days (today, or the next school day, picked first)
/// and that day's classes. Today's class on now is marked and fills as it goes.
class StudentTimetableTab extends ConsumerStatefulWidget {
  const StudentTimetableTab({super.key});

  @override
  ConsumerState<StudentTimetableTab> createState() =>
      _StudentTimetableTabState();
}

class _StudentTimetableTabState extends ConsumerState<StudentTimetableTab> {
  String? _picked;
  bool _week = false;
  Timer? _tick;

  @override
  void initState() {
    super.initState();
    _tick = Timer.periodic(const Duration(seconds: 30), (_) {
      if (mounted) setState(() {});
    });
  }

  @override
  void dispose() {
    _tick?.cancel();
    super.dispose();
  }

  /// A date in the coming week that falls on [day], for its localized name.
  static DateTime _dateFor(String day) {
    final now = DateTime.now();
    for (var i = 0; i < 7; i++) {
      final d = now.add(Duration(days: i));
      if (_isoDays[d.weekday - 1] == day) return d;
    }
    return now;
  }

  @override
  Widget build(BuildContext context) {
    final s = ref.watch(stringsProvider);
    final lang = ref.watch(formatsProvider).lang;
    final async = ref.watch(studentTimetableProvider);
    final entries = async.valueOrNull;

    final byDay = <String, List<TimetableEntry>>{};
    for (final e in entries ?? const <TimetableEntry>[]) {
      byDay.putIfAbsent(studentDayKey(e.dayOfWeek), () => []).add(e);
    }
    for (final list in byDay.values) {
      list.sort((a, b) => a.classNumber.compareTo(b.classNumber));
    }
    final days = [
      for (final d in _weekOrder)
        if (byDay.containsKey(d)) d,
    ];
    final today = _isoDays[DateTime.now().weekday - 1];
    // Default: today, else the next day that has classes.
    String? defaultDay;
    for (var i = 0; i < 7 && defaultDay == null; i++) {
      final d = _isoDays[DateTime.now().add(Duration(days: i)).weekday - 1];
      if (byDay.containsKey(d)) defaultDay = d;
    }
    final picked = (_picked != null && byDay.containsKey(_picked))
        ? _picked!
        : defaultDay;
    final classes = picked == null ? const <TimetableEntry>[] : byDay[picked]!;
    // The next school day after today, for packing the bag the night before.
    String? tomorrow;
    for (var i = 1; i < 8 && tomorrow == null; i++) {
      final d = _isoDays[DateTime.now().add(Duration(days: i)).weekday - 1];
      if (byDay.containsKey(d)) tomorrow = d;
    }

    return StudentTealPage(
      title: s.t('student.tab.timetable'),
      onRefresh: () async {
        ref.invalidate(studentTimetableProvider);
        await ref.read(studentTimetableProvider.future);
      },
      slivers: [
        if (async.isLoading && entries == null)
          const SliverToBoxAdapter(child: SizedBox(height: 240))
        else if (async.hasError && entries == null)
          SliverToBoxAdapter(
            child: Padding(
              padding: const EdgeInsets.only(top: AppSpace.lg),
              child: StudentQuiet(
                text: s.t('student.loadFailed'),
                action: s.t('common.retry'),
                onAction: () => ref.invalidate(studentTimetableProvider),
              ),
            ),
          )
        else if (days.isEmpty)
          SliverToBoxAdapter(
            child: Padding(
              padding: const EdgeInsets.only(top: AppSpace.lg),
              child: StudentQuiet(text: s.t('student.home.noClasses')),
            ),
          )
        else ...[
          SliverToBoxAdapter(
            child: Padding(
              padding: const EdgeInsets.fromLTRB(
                AppSpace.lg,
                AppSpace.lg,
                AppSpace.lg,
                0,
              ),
              child: CupertinoSlidingSegmentedControl<bool>(
                groupValue: _week,
                onValueChanged: (v) => setState(() => _week = v ?? false),
                children: {
                  false: Padding(
                    padding: const EdgeInsets.symmetric(vertical: 6),
                    child: Text(s.t('student.tt.byDay')),
                  ),
                  true: Padding(
                    padding: const EdgeInsets.symmetric(vertical: 6),
                    child: Text(s.t('student.tt.week')),
                  ),
                },
              ),
            ),
          ),
          if (_week) ...[
            SliverToBoxAdapter(
              child: StudentSectionTitle(title: s.t('student.tt.weekTitle')),
            ),
            SliverToBoxAdapter(
              child: _WeekTable(
                days: days,
                byDay: byDay,
                today: today,
                tomorrow: tomorrow,
                dayName: (d) => DateFormat.E(lang).format(_dateFor(d)),
                onOpenDay: (d) => setState(() {
                  _picked = d;
                  _week = false;
                }),
              ),
            ),
            if (tomorrow != null)
              SliverToBoxAdapter(
                child: Padding(
                  padding: const EdgeInsets.fromLTRB(
                    AppSpace.xl,
                    AppSpace.md,
                    AppSpace.xl,
                    0,
                  ),
                  child: Text(
                    s.f('student.tt.bag', {
                      'day': DateFormat.EEEE(lang).format(_dateFor(tomorrow)),
                    }),
                    style: Theme.of(context).textTheme.bodySmall?.copyWith(
                      color: Theme.of(context).colorScheme.onSurfaceVariant,
                    ),
                  ),
                ),
              ),
          ] else ...[
            SliverToBoxAdapter(
              child: Padding(
                padding: const EdgeInsets.fromLTRB(
                  AppSpace.lg,
                  AppSpace.lg,
                  AppSpace.lg,
                  0,
                ),
                child: Row(
                  children: [
                    for (final d in days)
                      Expanded(
                        child: _DayButton(
                          short: DateFormat.E(lang).format(_dateFor(d)),
                          long: DateFormat.EEEE(lang).format(_dateFor(d)),
                          count: byDay[d]!.length,
                          selected: d == picked,
                          isToday: d == today,
                          onTap: () => setState(() => _picked = d),
                        ),
                      ),
                  ],
                ),
              ),
            ),
            SliverToBoxAdapter(
              child: StudentSectionTitle(
                title: picked == today
                    ? s.t('student.tt.today')
                    : DateFormat.EEEE(lang).format(_dateFor(picked!)),
              ),
            ),
            SliverToBoxAdapter(
              child: StudentPanelRows(
                indent: 58,
                children: [
                  for (final c in classes)
                    _ClassRow(entry: c, today: picked == today),
                ],
              ),
            ),
          ],
        ],
      ],
    );
  }
}

class _DayButton extends StatelessWidget {
  const _DayButton({
    required this.short,
    required this.long,
    required this.count,
    required this.selected,
    required this.isToday,
    required this.onTap,
  });

  final String short;
  final String long;
  final int count;
  final bool selected;
  final bool isToday;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final colors = theme.colorScheme;
    final accent = studentAccent(context);
    final dark = theme.brightness == Brightness.dark;
    final fg = selected
        ? (dark ? colors.surface : colors.onPrimary)
        : colors.onSurface;
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 3),
      child: Semantics(
        button: true,
        selected: selected,
        label: long,
        child: ExcludeSemantics(
          child: Material(
            color: selected ? accent : studentPanelColor(context),
            shape: RoundedRectangleBorder(
              borderRadius: BorderRadius.circular(AppRadius.md),
              side: BorderSide(
                color: selected ? accent : colors.outlineVariant,
              ),
            ),
            child: InkWell(
              borderRadius: BorderRadius.circular(AppRadius.md),
              onTap: onTap,
              child: SizedBox(
                height: 64,
                child: Column(
                  mainAxisAlignment: MainAxisAlignment.center,
                  children: [
                    Text(
                      short,
                      maxLines: 1,
                      style: theme.textTheme.titleSmall?.copyWith(
                        fontWeight: FontWeight.w700,
                        color: fg,
                      ),
                    ),
                    const SizedBox(height: AppSpace.xs),
                    // A warm dot marks today.
                    Container(
                      width: 6,
                      height: 6,
                      decoration: BoxDecoration(
                        color: isToday
                            ? StudentWarm.of(context)
                            : Colors.transparent,
                        shape: BoxShape.circle,
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class _ClassRow extends ConsumerWidget {
  const _ClassRow({required this.entry, required this.today});

  final TimetableEntry entry;
  final bool today;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(stringsProvider);
    final theme = Theme.of(context);
    final colors = theme.colorScheme;
    final now = DateTime.now();
    final nowMin = now.hour * 60 + now.minute;
    final start = _minutes(entry.startTime) ?? 0;
    final end = _minutes(entry.endTime) ?? 0;
    final on = today && start <= nowMin && nowMin < end;
    final over = today && nowMin >= end;
    final teacher = entry.teacherName;
    return Padding(
      padding: const EdgeInsets.symmetric(
        horizontal: AppSpace.lg,
        vertical: AppSpace.md,
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Padding(
            padding: const EdgeInsets.only(top: 2),
            child: StudentBadge(text: '${entry.classNumber}', filled: on),
          ),
          const SizedBox(width: AppSpace.lg),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    Flexible(
                      child: Text(
                        entry.subject,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: theme.textTheme.titleMedium?.copyWith(
                          fontWeight: FontWeight.w600,
                          color: over ? colors.onSurfaceVariant : null,
                        ),
                      ),
                    ),
                    if (on) ...[
                      const SizedBox(width: AppSpace.sm),
                      StudentChip(label: s.t('student.tt.now'), urgent: true),
                    ],
                  ],
                ),
                if (teacher != null)
                  Text(
                    teacher,
                    style: theme.textTheme.bodyMedium?.copyWith(
                      color: colors.onSurfaceVariant,
                    ),
                  ),
                if (on) ...[
                  const SizedBox(height: AppSpace.sm),
                  ClipRRect(
                    borderRadius: BorderRadius.circular(3),
                    child: LinearProgressIndicator(
                      value:
                          ((nowMin - start) / (end - start).clamp(1, 1 << 20))
                              .clamp(0.0, 1.0),
                      minHeight: 6,
                      color: StudentWarm.of(context),
                      backgroundColor: colors.outlineVariant,
                    ),
                  ),
                ],
              ],
            ),
          ),
          const SizedBox(width: AppSpace.sm),
          Column(
            crossAxisAlignment: CrossAxisAlignment.end,
            children: [
              Text(
                entry.startTime,
                style: theme.textTheme.titleSmall?.copyWith(
                  fontWeight: FontWeight.w600,
                  fontFeatures: const [FontFeature.tabularFigures()],
                ),
              ),
              Text(
                entry.endTime,
                style: theme.textTheme.bodySmall?.copyWith(
                  color: colors.onSurfaceVariant,
                  fontFeatures: const [FontFeature.tabularFigures()],
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }
}

/// The whole week as one table: a column per school day, a row per class number.
/// The next school day is marked so the student can pack the bag the night before.
class _WeekTable extends ConsumerWidget {
  const _WeekTable({
    required this.days,
    required this.byDay,
    required this.today,
    required this.tomorrow,
    required this.dayName,
    required this.onOpenDay,
  });

  final List<String> days;
  final Map<String, List<TimetableEntry>> byDay;
  final String today;
  final String? tomorrow;
  final String Function(String day) dayName;
  final void Function(String day) onOpenDay;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(stringsProvider);
    final theme = Theme.of(context);
    final colors = theme.colorScheme;
    final warm = StudentWarm.of(context);
    var maxClass = 0;
    for (final list in byDay.values) {
      for (final e in list) {
        if (e.classNumber > maxClass) maxClass = e.classNumber;
      }
    }
    TimetableEntry? at(String day, int n) {
      for (final e in byDay[day]!) {
        if (e.classNumber == n) return e;
      }
      return null;
    }

    Widget column(String d) {
      final isTomorrow = d == tomorrow;
      final isToday = d == today;
      return Expanded(
        child: Semantics(
          button: true,
          label: dayName(d),
          child: GestureDetector(
            behavior: HitTestBehavior.opaque,
            onTap: () => onOpenDay(d),
            child: Container(
              margin: const EdgeInsets.symmetric(horizontal: 2),
              decoration: BoxDecoration(
                color: isTomorrow ? warm.withValues(alpha: 0.14) : null,
                borderRadius: BorderRadius.circular(12),
                border: isTomorrow ? Border.all(color: warm, width: 1.5) : null,
              ),
              child: Column(
                children: [
                  SizedBox(
                    height: 46,
                    child: Column(
                      mainAxisAlignment: MainAxisAlignment.center,
                      children: [
                        Text(
                          dayName(d),
                          style: theme.textTheme.labelLarge?.copyWith(
                            fontWeight: FontWeight.w700,
                            color: isToday ? studentAccent(context) : null,
                          ),
                        ),
                        if (isTomorrow)
                          Text(
                            s.t('student.tt.tomorrow'),
                            style: theme.textTheme.labelSmall?.copyWith(
                              color: StudentWarm.text(context),
                              fontWeight: FontWeight.w600,
                            ),
                          )
                        else if (isToday)
                          Text(
                            s.t('student.tt.todayShort'),
                            style: theme.textTheme.labelSmall?.copyWith(
                              color: studentAccent(context),
                              fontWeight: FontWeight.w600,
                            ),
                          ),
                      ],
                    ),
                  ),
                  for (var n = 1; n <= maxClass; n++)
                    Container(
                      height: 52,
                      alignment: Alignment.center,
                      padding: const EdgeInsets.symmetric(horizontal: 2),
                      decoration: BoxDecoration(
                        border: Border(
                          top: BorderSide(
                            color: colors.outlineVariant,
                            width: 0.5,
                          ),
                        ),
                      ),
                      child: _CellText(
                        text: at(d, n)?.subject ?? '',
                        style: theme.textTheme.bodySmall?.copyWith(
                          fontWeight: FontWeight.w600,
                          height: 1.2,
                        ),
                      ),
                    ),
                  const SizedBox(height: 4),
                ],
              ),
            ),
          ),
        ),
      );
    }

    return StudentPanel(
      child: Padding(
        padding: const EdgeInsets.symmetric(vertical: 4, horizontal: 4),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            SizedBox(
              width: 26,
              child: Column(
                children: [
                  const SizedBox(height: 46),
                  for (var n = 1; n <= maxClass; n++)
                    SizedBox(
                      height: 52,
                      child: Center(
                        child: Text(
                          '$n',
                          style: theme.textTheme.labelMedium?.copyWith(
                            color: colors.onSurfaceVariant,
                            fontFeatures: const [FontFeature.tabularFigures()],
                          ),
                        ),
                      ),
                    ),
                ],
              ),
            ),
            for (final d in days) column(d),
          ],
        ),
      ),
    );
  }
}

/// A subject name in a table cell: long names wrap at spaces, and a single long
/// word shrinks to fit instead of breaking in the middle.
class _CellText extends StatelessWidget {
  const _CellText({required this.text, this.style});

  final String text;
  final TextStyle? style;

  @override
  Widget build(BuildContext context) {
    final label = Text(
      text,
      textAlign: TextAlign.center,
      maxLines: 2,
      overflow: TextOverflow.ellipsis,
      style: style,
    );
    if (text.trim().contains(' ')) return label;
    return FittedBox(fit: BoxFit.scaleDown, child: label);
  }
}
