import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:intl/intl.dart' hide TextDirection;

import '../../core/theme/tokens.dart';
import '../../data/academics/class_news_api.dart';
import '../../l10n/formats.dart';
import '../../l10n/strings.dart';
import '../student/student_ui.dart';
import 'class_news_providers.dart';

DateTime _today() {
  final n = DateTime.now();
  return DateTime(n.year, n.month, n.day);
}

/// One exam with the schedule it belongs to.
typedef UpcomingExam = ({ExamSchedule schedule, ExamEntry exam});

/// Every exam from today on, across the published schedules, in date order.
List<UpcomingExam> upcomingExams(List<ExamSchedule> schedules) {
  final today = _today();
  final out = <UpcomingExam>[
    for (final s in schedules)
      for (final e in s.entries)
        if (!e.date.isBefore(today)) (schedule: s, exam: e),
  ]..sort((a, b) => a.exam.date.compareTo(b.exam.date));
  return out;
}

/// The letter on a subject's badge: its first letter, skipping the Arabic article "ال".
String subjectLetter(String subject) {
  final name = subject.trim();
  if (name.isEmpty) return '·';
  final chars = name.characters;
  if (name.startsWith('ال') && chars.length > 2) return chars.elementAt(2);
  return chars.first.toUpperCase();
}

/// "Today", "Tomorrow", "In 3 days" for an exam date.
String examCountdown(AppStrings s, String lang, DateTime date) {
  final days = date.difference(_today()).inDays;
  if (days <= 0) return s.t('classNews.today');
  if (days == 1) return s.t('classNews.tomorrow');
  if (lang == 'ar') {
    if (days == 2) return 'بعد يومين';
    if (days <= 10) return 'بعد $days أيام';
    return 'بعد $days يومًا';
  }
  return s.f('classNews.inDays', {'n': '$days'});
}

/// "Today", "Yesterday" or the weekday and date of a summary.
String dayLabel(AppStrings s, String lang, DateTime date) {
  final days = _today().difference(date).inDays;
  if (days == 0) return s.t('classNews.today');
  if (days == 1) return s.t('classNews.yesterday');
  return DateFormat.MMMMEEEEd(lang).format(date);
}

/// The next exam: the subject, its day, a countdown in the warm accent and what to study.
class NextExamCard extends ConsumerWidget {
  const NextExamCard({
    super.key,
    required this.next,
    required this.left,
    this.onSeeAll,
  });

  final UpcomingExam next;

  /// How many exams are still to come, this one included.
  final int left;
  final VoidCallback? onSeeAll;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(stringsProvider);
    final lang = ref.watch(formatsProvider).lang;
    final theme = Theme.of(context);
    final colors = theme.colorScheme;
    final fg = colors.onPrimaryContainer;
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: AppSpace.lg),
      child: DecoratedBox(
        decoration: BoxDecoration(
          color: colors.primaryContainer,
          borderRadius: BorderRadius.circular(AppRadius.hero),
        ),
        child: Padding(
          padding: const EdgeInsets.all(AppSpace.xl),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              MergeSemantics(
                child: Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            s.t('classNews.nextExam'),
                            style: theme.textTheme.titleSmall?.copyWith(
                              color: fg,
                              fontWeight: FontWeight.w600,
                            ),
                          ),
                          const SizedBox(height: AppSpace.xxs),
                          Text(
                            next.exam.subject,
                            style: theme.textTheme.headlineMedium?.copyWith(
                              color: fg,
                              fontWeight: FontWeight.w700,
                            ),
                          ),
                          Text(
                            DateFormat.MMMMEEEEd(lang).format(next.exam.date),
                            style: theme.textTheme.bodyLarge?.copyWith(
                              color: fg.withValues(alpha: 0.8),
                            ),
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(width: AppSpace.md),
                    Text(
                      examCountdown(s, lang, next.exam.date),
                      textAlign: TextAlign.end,
                      style: theme.textTheme.titleLarge?.copyWith(
                        color: StudentWarm.text(context),
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: AppSpace.lg),
              Text(
                s.t('classNews.toStudy'),
                style: theme.textTheme.labelLarge?.copyWith(
                  color: fg.withValues(alpha: 0.8),
                ),
              ),
              const SizedBox(height: AppSpace.xxs),
              Text(
                next.exam.material,
                style: theme.textTheme.bodyLarge?.copyWith(color: fg),
              ),
              if (onSeeAll != null && left > 1) ...[
                const SizedBox(height: AppSpace.lg),
                Row(
                  children: [
                    Expanded(
                      child: Text(
                        s.f('classNews.examsLeft', {'n': '$left'}),
                        style: theme.textTheme.bodyMedium?.copyWith(
                          color: fg.withValues(alpha: 0.8),
                        ),
                      ),
                    ),
                    FilledButton(
                      onPressed: onSeeAll,
                      child: Text(s.t('classNews.allExams')),
                    ),
                  ],
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }
}

/// Every exam still to come, one row each: the date, the subject and what to study.
class ExamListPanel extends ConsumerWidget {
  const ExamListPanel({super.key, required this.exams});

  final List<UpcomingExam> exams;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final lang = ref.watch(formatsProvider).lang;
    final theme = Theme.of(context);
    final colors = theme.colorScheme;
    return StudentPanelRows(
      indent: 70,
      children: [
        for (final e in exams)
          MergeSemantics(
            child: Padding(
              padding: const EdgeInsets.symmetric(
                horizontal: AppSpace.lg,
                vertical: AppSpace.md,
              ),
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  SizedBox(
                    width: 42,
                    child: Column(
                      children: [
                        Text(
                          DateFormat.E(lang).format(e.exam.date),
                          style: theme.textTheme.labelMedium?.copyWith(
                            color: colors.onSurfaceVariant,
                          ),
                        ),
                        Text(
                          DateFormat.d(lang).format(e.exam.date),
                          style: theme.textTheme.titleLarge?.copyWith(
                            fontWeight: FontWeight.w700,
                          ),
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(width: AppSpace.lg),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          e.exam.subject,
                          style: theme.textTheme.titleMedium?.copyWith(
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                        Text(
                          e.exam.material,
                          style: theme.textTheme.bodyMedium?.copyWith(
                            color: colors.onSurfaceVariant,
                          ),
                        ),
                      ],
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

/// One day's summary: each subject with what was studied, then the note to parents.
class ClassDayCard extends ConsumerWidget {
  const ClassDayCard({super.key, required this.day});

  final ClassDay day;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(stringsProvider);
    final theme = Theme.of(context);
    final colors = theme.colorScheme;
    final note = day.noteToParents;
    return StudentPanel(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          for (var i = 0; i < day.entries.length; i++) ...[
            if (i > 0)
              Divider(height: 1, indent: 54, color: colors.outlineVariant),
            MergeSemantics(
              child: Padding(
                padding: const EdgeInsets.symmetric(
                  horizontal: AppSpace.lg,
                  vertical: AppSpace.md,
                ),
                child: Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Padding(
                      padding: const EdgeInsets.only(top: 2),
                      child: StudentBadge(
                        text: subjectLetter(day.entries[i].subject),
                      ),
                    ),
                    const SizedBox(width: AppSpace.md + 2),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            day.entries[i].subject,
                            style: theme.textTheme.titleMedium?.copyWith(
                              fontWeight: FontWeight.w600,
                            ),
                          ),
                          Text(
                            day.entries[i].text,
                            style: theme.textTheme.bodyMedium,
                          ),
                        ],
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ],
          if (note != null && note.isNotEmpty)
            Container(
              margin: EdgeInsets.fromLTRB(
                AppSpace.md,
                day.entries.isEmpty ? AppSpace.md : AppSpace.xs,
                AppSpace.md,
                AppSpace.md,
              ),
              padding: const EdgeInsets.all(AppSpace.md),
              decoration: BoxDecoration(
                color: StudentWarm.of(context).withValues(alpha: 0.14),
                borderRadius: BorderRadius.circular(AppRadius.md),
              ),
              child: MergeSemantics(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      s.t('classNews.noteToParents'),
                      style: theme.textTheme.labelLarge?.copyWith(
                        color: StudentWarm.text(context),
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                    const SizedBox(height: AppSpace.xxs),
                    Text(note, style: theme.textTheme.bodyMedium),
                  ],
                ),
              ),
            ),
        ],
      ),
    );
  }
}

/// The whole page as slivers: the next exam (and the rest), then what the class studied each day.
/// Used by the Student app's Study tab and the Parent app's class screen.
List<Widget> classNewsSlivers(
  BuildContext context,
  WidgetRef ref, {
  required bool showAllExams,
  VoidCallback? onSeeAllExams,
}) {
  final s = ref.watch(stringsProvider);
  final lang = ref.watch(formatsProvider).lang;
  final daysAsync = ref.watch(classDaysProvider);
  final examsAsync = ref.watch(examSchedulesProvider);
  final days = daysAsync.valueOrNull;
  final upcoming = upcomingExams(examsAsync.valueOrNull ?? const []);

  if ((daysAsync.isLoading && days == null) ||
      (examsAsync.isLoading && !examsAsync.hasValue)) {
    return const [SliverToBoxAdapter(child: SizedBox(height: 240))];
  }
  if (daysAsync.hasError && days == null) {
    return [
      SliverToBoxAdapter(
        child: Padding(
          padding: const EdgeInsets.only(top: AppSpace.lg),
          child: StudentQuiet(
            text: s.t('student.loadFailed'),
            action: s.t('common.retry'),
            onAction: () {
              ref.invalidate(classDaysProvider);
              ref.invalidate(examSchedulesProvider);
            },
          ),
        ),
      ),
    ];
  }
  if ((days ?? const []).isEmpty && upcoming.isEmpty) {
    return [
      SliverToBoxAdapter(
        child: Padding(
          padding: const EdgeInsets.only(top: AppSpace.lg),
          child: StudentQuiet(text: s.t('classNews.empty')),
        ),
      ),
    ];
  }
  return [
    if (upcoming.isNotEmpty) ...[
      SliverToBoxAdapter(
        child: StudentSectionTitle(title: upcoming.first.schedule.title),
      ),
      SliverToBoxAdapter(
        child: NextExamCard(
          next: upcoming.first,
          left: upcoming.length,
          onSeeAll: showAllExams ? null : onSeeAllExams,
        ),
      ),
      if (showAllExams && upcoming.length > 1) ...[
        SliverToBoxAdapter(
          child: StudentSectionTitle(title: s.t('classNews.afterThat')),
        ),
        SliverToBoxAdapter(
          child: ExamListPanel(exams: upcoming.skip(1).toList()),
        ),
      ],
    ],
    if ((days ?? const []).isNotEmpty) ...[
      for (final d in days!) ...[
        SliverToBoxAdapter(
          child: StudentSectionTitle(title: dayLabel(s, lang, d.date)),
        ),
        SliverToBoxAdapter(child: ClassDayCard(day: d)),
      ],
    ],
  ];
}

/// A full page of exams and daily summaries (opened from a push, from the Parent home, or from
/// the Study tab's "All exams").
class ClassNewsScreen extends ConsumerWidget {
  const ClassNewsScreen({super.key, this.examsOnly = false});

  final bool examsOnly;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(stringsProvider);
    final bottom = MediaQuery.paddingOf(context).bottom;
    final upcoming = upcomingExams(
      ref.watch(examSchedulesProvider).valueOrNull ?? const [],
    );
    return Scaffold(
      backgroundColor: studentPageColor(context),
      appBar: AppBar(
        backgroundColor: studentPageColor(context),
        title: Text(
          s.t(examsOnly ? 'classNews.exams' : 'classNews.screenTitle'),
        ),
      ),
      body: RefreshIndicator.adaptive(
        onRefresh: () async {
          ref.invalidate(classDaysProvider);
          ref.invalidate(examSchedulesProvider);
          await ref.read(examSchedulesProvider.future);
        },
        child: CustomScrollView(
          slivers: [
            if (examsOnly)
              SliverToBoxAdapter(
                child: Padding(
                  padding: const EdgeInsets.only(top: AppSpace.lg),
                  child: upcoming.isEmpty
                      ? StudentQuiet(text: s.t('classNews.noExams'))
                      : ExamListPanel(exams: upcoming),
                ),
              )
            else
              ...classNewsSlivers(context, ref, showAllExams: true),
            SliverPadding(
              padding: EdgeInsets.only(bottom: bottom + AppSpace.xxl),
            ),
          ],
        ),
      ),
    );
  }
}
