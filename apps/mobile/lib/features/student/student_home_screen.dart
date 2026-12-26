import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:intl/intl.dart' hide TextDirection;

import '../../core/theme/tokens.dart';
import '../../data/student/student_api.dart';
import '../../l10n/formats.dart';
import '../../l10n/strings.dart';
import '../communication/messages_screen.dart';
import '../settings/app_lock_widgets.dart';
import '../settings/locale_toggle.dart';
import '../shell/dashboard_widgets.dart';
import 'student_providers.dart';

/// Student "My day" tab: the homework that needs doing (with attendance beside it), the
/// day's classes, what is due soon, and the student's progress. It owns its header, so
/// [StudentShell] shows no app bar while this tab is open.
class StudentDashboardTab extends ConsumerWidget {
  const StudentDashboardTab({super.key, this.onOpenHomework, this.onOpenTimetable});

  /// Switches the app to the Homework tab.
  final VoidCallback? onOpenHomework;

  /// Switches the app to the Timetable tab.
  final VoidCallback? onOpenTimetable;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(stringsProvider);
    final dashAsync = ref.watch(studentDashboardProvider);
    final bottom = MediaQuery.paddingOf(context).bottom;

    Future<void> refresh() async {
      ref
        ..invalidate(studentDashboardProvider)
        ..invalidate(studentTimetableProvider)
        ..invalidate(studentHomeworkProvider);
      await ref.read(studentDashboardProvider.future);
    }

    return RefreshIndicator.adaptive(
      onRefresh: refresh,
      child: CustomScrollView(
        slivers: [
          SliverAppBar.medium(
            title: Text(s.t('student.tab.home')),
            backgroundColor: Theme.of(context).scaffoldBackgroundColor,
            scrolledUnderElevation: 0,
            actions: const [
              MessagesBellButton(),
              LocaleToggleButton(),
              AccountMenuButton(),
              SizedBox(width: AppSpace.xs),
            ],
          ),
          SliverToBoxAdapter(
            child: dashAsync.when(
              loading: () => const _HeroSkeleton(),
              error: (e, _) => Padding(
                padding: const EdgeInsets.symmetric(horizontal: AppSpace.screen),
                child: AsyncSection(
                  loading: false,
                  error: e,
                  onRetry: () => ref.invalidate(studentDashboardProvider),
                  child: const SizedBox(),
                ),
              ),
              data: (dash) => _HomeworkHero(dash: dash, onOpenHomework: onOpenHomework),
            ),
          ),
          _TodayClasses(onOpenTimetable: onOpenTimetable),
          _DueSoon(onOpenHomework: onOpenHomework),
          if (dashAsync.valueOrNull case final dash?) _Progress(dash: dash),
          SliverPadding(padding: EdgeInsets.only(bottom: bottom + AppSpace.xxl)),
        ],
      ),
    );
  }
}

/// The focal point: how much homework is due, with the way to it, and the attendance ring.
class _HomeworkHero extends ConsumerWidget {
  const _HomeworkHero({required this.dash, this.onOpenHomework});

  final StudentDashboard dash;
  final VoidCallback? onOpenHomework;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(stringsProvider);
    final f = ref.watch(formatsProvider);
    final theme = Theme.of(context);
    final colors = theme.colorScheme;
    final rate = attendanceRate(dash.attendanceLast30Days);
    final due = dash.upcomingHomework;
    return Padding(
      padding: const EdgeInsets.fromLTRB(AppSpace.screen, AppSpace.sm, AppSpace.screen, 0),
      child: DecoratedBox(
        decoration: BoxDecoration(
          color: colors.primaryContainer,
          borderRadius: BorderRadius.circular(AppRadius.hero),
        ),
        child: Padding(
          padding: const EdgeInsets.all(AppSpace.xl),
          child: Row(
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    MergeSemantics(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          if (due > 0)
                            Text(
                              f.number(due),
                              style: theme.textTheme.displayMedium?.copyWith(
                                color: colors.onPrimaryContainer,
                                fontWeight: FontWeight.w700,
                                height: 1,
                                fontFeatures: const [FontFeature.tabularFigures()],
                              ),
                            ),
                          const SizedBox(height: AppSpace.xs),
                          Text(
                            due > 0 ? s.t('student.home.homeworkDue') : s.t('student.home.allDone'),
                            style: theme.textTheme.titleMedium
                                ?.copyWith(color: colors.onPrimaryContainer),
                          ),
                        ],
                      ),
                    ),
                    if (dash.currentStreak > 0) ...[
                      const SizedBox(height: AppSpace.xxs),
                      Text(
                        s.f('student.home.streak', {'n': f.number(dash.currentStreak)}),
                        style: theme.textTheme.bodyMedium?.copyWith(
                          color: colors.onPrimaryContainer.withValues(alpha: 0.75),
                        ),
                      ),
                    ],
                    if (due > 0) ...[
                      const SizedBox(height: AppSpace.lg),
                      FilledButton(
                        onPressed: onOpenHomework,
                        child: Text(s.t('student.home.openHomework')),
                      ),
                    ],
                  ],
                ),
              ),
              if (rate != null) ...[
                const SizedBox(width: AppSpace.lg),
                _AttendanceRing(rate: rate, label: s.t('student.home.attendance')),
              ],
            ],
          ),
        ),
      ),
    );
  }
}

class _AttendanceRing extends StatelessWidget {
  const _AttendanceRing({required this.rate, required this.label});

  final int rate;
  final String label;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final colors = theme.colorScheme;
    final reduce = MediaQuery.disableAnimationsOf(context);
    return Semantics(
      label: label,
      value: '$rate%',
      child: ExcludeSemantics(
        child: Column(
          children: [
            TweenAnimationBuilder<double>(
              tween: Tween(begin: 0, end: rate / 100),
              duration: reduce ? Duration.zero : const Duration(milliseconds: 900),
              curve: Curves.easeOutCubic,
              builder: (context, value, _) => SizedBox.square(
                dimension: 92,
                child: Stack(
                  alignment: Alignment.center,
                  children: [
                    SizedBox.expand(
                      child: CircularProgressIndicator(
                        value: value,
                        strokeWidth: 9,
                        strokeCap: StrokeCap.round,
                        color: colors.primary,
                        backgroundColor: colors.onPrimaryContainer.withValues(alpha: 0.12),
                      ),
                    ),
                    Text(
                      '$rate%',
                      style: theme.textTheme.titleLarge?.copyWith(
                        color: colors.onPrimaryContainer,
                        fontWeight: FontWeight.w700,
                        fontFeatures: const [FontFeature.tabularFigures()],
                      ),
                    ),
                  ],
                ),
              ),
            ),
            const SizedBox(height: AppSpace.sm),
            SizedBox(
              width: 100,
              child: Text(
                label,
                textAlign: TextAlign.center,
                maxLines: 2,
                style: theme.textTheme.labelSmall
                    ?.copyWith(color: colors.onPrimaryContainer.withValues(alpha: 0.75)),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _HeroSkeleton extends StatelessWidget {
  const _HeroSkeleton();

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.fromLTRB(AppSpace.screen, AppSpace.sm, AppSpace.screen, 0),
      child: SizedBox(
        height: 180,
        child: DecoratedBox(
          decoration: BoxDecoration(
            color: Theme.of(context).colorScheme.surfaceContainerHighest,
            borderRadius: BorderRadius.circular(AppRadius.hero),
          ),
        ),
      ),
    );
  }
}

/// Section title with an optional trailing text button.
class _SectionHeader extends StatelessWidget {
  const _SectionHeader({required this.title, this.action, this.onAction});

  final String title;
  final String? action;
  final VoidCallback? onAction;

  @override
  Widget build(BuildContext context) {
    final label = action;
    return Padding(
      padding: const EdgeInsets.fromLTRB(AppSpace.screen, AppSpace.xxl, AppSpace.sm, AppSpace.xs),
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

const _apiDays = ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY', 'SUNDAY'];

/// Today's classes, or the next school day's when today has none (the weekend).
class _TodayClasses extends ConsumerWidget {
  const _TodayClasses({this.onOpenTimetable});

  final VoidCallback? onOpenTimetable;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(stringsProvider);
    final lang = ref.watch(formatsProvider).lang;
    final async = ref.watch(studentTimetableProvider);
    final entries = async.valueOrNull;
    if (entries == null) return const SliverToBoxAdapter(child: SizedBox());

    final now = DateTime.now();
    var day = now;
    var classes = <TimetableEntry>[];
    for (var i = 0; i < 7 && classes.isEmpty; i++) {
      day = now.add(Duration(days: i));
      final name = _apiDays[day.weekday - 1];
      classes = entries.where((e) => e.dayOfWeek.toUpperCase() == name).toList()
        ..sort((a, b) => a.classNumber.compareTo(b.classNumber));
    }
    final isToday = day.day == now.day;
    final title = classes.isEmpty || isToday
        ? s.t('student.home.classesToday')
        : s.f('student.home.classesOn', {'day': DateFormat.EEEE(lang).format(day)});

    return SliverMainAxisGroup(
      slivers: [
        SliverToBoxAdapter(
          child: _SectionHeader(
            title: title,
            action: s.t('student.tab.timetable'),
            onAction: onOpenTimetable,
          ),
        ),
        if (classes.isEmpty)
          SliverToBoxAdapter(child: _QuietLine(text: s.t('student.home.noClasses')))
        else
          SliverList.separated(
            itemCount: classes.length,
            separatorBuilder: (_, __) => const Divider(height: 1, indent: AppSpace.screen + 56),
            itemBuilder: (context, i) => _ClassRow(entry: classes[i]),
          ),
      ],
    );
  }
}

class _ClassRow extends StatelessWidget {
  const _ClassRow({required this.entry});

  final TimetableEntry entry;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final colors = theme.colorScheme;
    final teacher = entry.teacherName;
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: AppSpace.screen, vertical: AppSpace.md),
      child: Row(
        children: [
          _Monogram(text: '${entry.classNumber}', seed: entry.subject),
          const SizedBox(width: AppSpace.lg),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  entry.subject,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: theme.textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w600),
                ),
                if (teacher != null)
                  Text(
                    teacher,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: theme.textTheme.bodyMedium?.copyWith(color: colors.onSurfaceVariant),
                  ),
              ],
            ),
          ),
          const SizedBox(width: AppSpace.sm),
          Text(
            '${entry.startTime} – ${entry.endTime}',
            // Times read left to right in Arabic too.
            textDirection: TextDirection.ltr,
            style: theme.textTheme.bodyMedium?.copyWith(
              color: colors.onSurfaceVariant,
              fontFeatures: const [FontFeature.tabularFigures()],
            ),
          ),
        ],
      ),
    );
  }
}

/// A 44pt circle with a short text on one of three tonal containers, picked stably from [seed].
class _Monogram extends StatelessWidget {
  const _Monogram({required this.text, required this.seed});

  final String text;
  final String seed;

  @override
  Widget build(BuildContext context) {
    final colors = Theme.of(context).colorScheme;
    final pairs = [
      (colors.primaryContainer, colors.onPrimaryContainer),
      (colors.secondaryContainer, colors.onSecondaryContainer),
      (colors.tertiaryContainer, colors.onTertiaryContainer),
    ];
    final (bg, fg) = pairs[seed.codeUnits.fold<int>(0, (a, b) => a + b) % pairs.length];
    return CircleAvatar(
      radius: 22,
      backgroundColor: bg,
      child: Text(
        text,
        style: Theme.of(context).textTheme.titleMedium?.copyWith(color: fg, fontWeight: FontWeight.w700),
      ),
    );
  }
}

/// The next homework, soonest first, with how soon each is due.
class _DueSoon extends ConsumerWidget {
  const _DueSoon({this.onOpenHomework});

  final VoidCallback? onOpenHomework;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(stringsProvider);
    final items = ref.watch(studentHomeworkProvider).valueOrNull;
    if (items == null || items.isEmpty) return const SliverToBoxAdapter(child: SizedBox());
    final sorted = [...items]..sort((a, b) => a.dueDate.compareTo(b.dueDate));
    final shown = sorted.take(3).toList();
    return SliverMainAxisGroup(
      slivers: [
        SliverToBoxAdapter(
          child: _SectionHeader(
            title: s.t('student.home.dueSoon'),
            action: items.length > shown.length ? s.t('student.home.seeAll') : null,
            onAction: onOpenHomework,
          ),
        ),
        SliverList.separated(
          itemCount: shown.length,
          separatorBuilder: (_, __) => const Divider(height: 1, indent: AppSpace.screen + 56),
          itemBuilder: (context, i) => _HomeworkRow(item: shown[i], onTap: onOpenHomework),
        ),
      ],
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
    final due = DateTime.tryParse(item.dueDate);
    final today = DateUtils.dateOnly(DateTime.now());
    final days = due == null ? null : DateUtils.dateOnly(due).difference(today).inDays;
    final (label, urgent) = switch (days) {
      null => (item.dueDate, false),
      < 0 => (s.t('student.home.late'), true),
      0 => (s.t('student.home.dueToday'), true),
      1 => (s.t('student.home.dueTomorrow'), false),
      < 7 => (DateFormat.E(lang).format(due!), false),
      _ => (DateFormat.MMMd(lang).format(due!), false),
    };
    return InkWell(
      onTap: onTap,
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: AppSpace.screen, vertical: AppSpace.md),
        child: Row(
          children: [
            _Monogram(text: item.subject.characters.first, seed: item.subject),
            const SizedBox(width: AppSpace.lg),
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
                    item.subject,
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
                color: urgent ? colors.primary : colors.surfaceContainerHighest,
                borderRadius: BorderRadius.circular(999),
              ),
              child: Padding(
                padding: const EdgeInsets.symmetric(horizontal: AppSpace.md, vertical: AppSpace.xs),
                child: Text(
                  label,
                  style: theme.textTheme.labelLarge?.copyWith(
                    color: urgent ? colors.onPrimary : colors.onSurfaceVariant,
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

/// Points, level, streak and badges as plain figures with small labels.
class _Progress extends ConsumerWidget {
  const _Progress({required this.dash});

  final StudentDashboard dash;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(stringsProvider);
    final f = ref.watch(formatsProvider);
    final figures = [
      (f.number(dash.totalPoints), s.t('metric.points')),
      (f.number(dash.level), s.t('metric.level')),
      (f.number(dash.currentStreak), s.t('metric.streak')),
      (f.number(dash.achievementCount), s.t('metric.achievements')),
    ];
    return SliverMainAxisGroup(
      slivers: [
        SliverToBoxAdapter(child: _SectionHeader(title: s.t('student.home.progress'))),
        SliverToBoxAdapter(
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: AppSpace.screen, vertical: AppSpace.sm),
            child: Row(
              children: [
                for (final (value, label) in figures) Expanded(child: _Figure(value: value, label: label)),
              ],
            ),
          ),
        ),
      ],
    );
  }
}

class _Figure extends StatelessWidget {
  const _Figure({required this.value, required this.label});

  final String value;
  final String label;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return MergeSemantics(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            value,
            style: theme.textTheme.headlineSmall?.copyWith(
              fontWeight: FontWeight.w700,
              fontFeatures: const [FontFeature.tabularFigures()],
            ),
          ),
          Text(
            label,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: theme.textTheme.bodySmall?.copyWith(color: theme.colorScheme.onSurfaceVariant),
          ),
        ],
      ),
    );
  }
}

class _QuietLine extends StatelessWidget {
  const _QuietLine({required this.text});

  final String text;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: AppSpace.screen, vertical: AppSpace.sm),
      child: Text(
        text,
        style: Theme.of(context)
            .textTheme
            .bodyMedium
            ?.copyWith(color: Theme.of(context).colorScheme.onSurfaceVariant),
      ),
    );
  }
}
