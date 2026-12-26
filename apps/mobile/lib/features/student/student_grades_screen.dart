import 'package:flutter/cupertino.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/theme/tokens.dart';
import '../../data/academics/academics_api.dart';
import '../../l10n/formats.dart';
import '../../l10n/strings.dart';
import 'student_providers.dart';
import 'student_ui.dart';

/// The student's own grades, term by term (owner, 26 Dec 2026): a switch for each semester
/// and the whole year, the overall figure for the period, then each subject with its marks in
/// the order the term runs (first month, second month, participation, final), each out of its
/// own maximum, and the subject's total. Only the exams the school turned on for the grade come
/// back from the server.
class StudentGradesTab extends ConsumerStatefulWidget {
  const StudentGradesTab({super.key});

  @override
  ConsumerState<StudentGradesTab> createState() => _StudentGradesTabState();
}

class _StudentGradesTabState extends ConsumerState<StudentGradesTab> {
  /// The picked semester id; '' is the whole year. Null until the student picks.
  String? _picked;

  @override
  Widget build(BuildContext context) {
    final s = ref.watch(stringsProvider);
    final yearAsync = ref.watch(studentGradeReportProvider);
    final year = yearAsync.valueOrNull;
    final semesters = year?.semesters ?? const [];
    // Open on the latest semester with marks, until the student picks.
    var period = _picked ?? (semesters.isEmpty ? '' : semesters.last.id);
    if (period.isNotEmpty && !semesters.any((x) => x.id == period)) {
      period = '';
    }
    final termAsync = period.isEmpty
        ? null
        : ref.watch(studentSemesterReportProvider(period));
    final report = period.isEmpty ? year : termAsync?.valueOrNull;
    final periodName = period.isEmpty
        ? s.t('grades.wholeYear')
        : semesters.firstWhere((x) => x.id == period).name;
    final subjects = [...?report?.subjects]
      ..sort((a, b) => a.subject.compareTo(b.subject));

    Future<void> refresh() async {
      ref.invalidate(studentGradeReportProvider);
      if (period.isNotEmpty) {
        ref.invalidate(studentSemesterReportProvider(period));
      }
      await ref.read(studentGradeReportProvider.future);
    }

    return StudentTealPage(
      title: s.t('student.tab.grades'),
      chip: semesters.isEmpty ? null : StudentStatusChip(text: periodName),
      onRefresh: refresh,
      slivers: [
        if (yearAsync.isLoading && year == null)
          const SliverToBoxAdapter(child: SizedBox(height: 240))
        else if (yearAsync.hasError && year == null)
          SliverToBoxAdapter(
            child: Padding(
              padding: const EdgeInsets.only(top: AppSpace.lg),
              child: StudentQuiet(
                text: s.t('student.loadFailed'),
                action: s.t('common.retry'),
                onAction: () => ref.invalidate(studentGradeReportProvider),
              ),
            ),
          )
        else ...[
          if (semesters.isNotEmpty)
            SliverToBoxAdapter(
              child: Padding(
                padding: const EdgeInsets.fromLTRB(
                  AppSpace.lg,
                  AppSpace.lg,
                  AppSpace.lg,
                  0,
                ),
                child: CupertinoSlidingSegmentedControl<String>(
                  groupValue: period,
                  onValueChanged: (v) => setState(() => _picked = v ?? ''),
                  children: {
                    for (final x in semesters) x.id: _Segment(text: x.name),
                    '': _Segment(text: s.t('grades.wholeYear')),
                  },
                ),
              ),
            ),
          if (report == null && termAsync != null && termAsync.hasError)
            SliverToBoxAdapter(
              child: Padding(
                padding: const EdgeInsets.only(top: AppSpace.lg),
                child: StudentQuiet(
                  text: s.t('student.loadFailed'),
                  action: s.t('common.retry'),
                  onAction: () =>
                      ref.invalidate(studentSemesterReportProvider(period)),
                ),
              ),
            )
          else if (report == null)
            const SliverToBoxAdapter(child: SizedBox(height: 240))
          else if (subjects.isEmpty)
            SliverToBoxAdapter(
              child: Padding(
                padding: const EdgeInsets.only(top: AppSpace.lg),
                child: StudentQuiet(text: s.t('grades.empty')),
              ),
            )
          else ...[
            SliverToBoxAdapter(
              child: _LeadCard(
                label: periodName,
                percent: report.overallPercent,
                subjects: subjects,
              ),
            ),
            SliverToBoxAdapter(
              child: StudentSectionTitle(title: s.t('grades.subjects')),
            ),
            for (final sub in subjects)
              SliverToBoxAdapter(
                child: Padding(
                  padding: const EdgeInsets.only(bottom: AppSpace.md),
                  child: _SubjectCard(subject: sub, wholeYear: period.isEmpty),
                ),
              ),
          ],
        ],
      ],
    );
  }
}

class _Segment extends StatelessWidget {
  const _Segment({required this.text});

  final String text;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.symmetric(vertical: 6, horizontal: 4),
    child: Text(text, maxLines: 1, overflow: TextOverflow.ellipsis),
  );
}

/// The one dark teal lead card, as in the Parent app: the period and its overall figure.
class _LeadCard extends ConsumerWidget {
  const _LeadCard({
    required this.label,
    required this.percent,
    required this.subjects,
  });

  final String label;
  final double percent;
  final List<SubjectReport> subjects;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(stringsProvider);
    final f = ref.watch(formatsProvider);
    final theme = Theme.of(context);
    final total = subjects.fold<int>(0, (n, x) => n + x.count);
    return Padding(
      padding: const EdgeInsets.fromLTRB(
        AppSpace.lg,
        AppSpace.lg,
        AppSpace.lg,
        0,
      ),
      child: DecoratedBox(
        decoration: BoxDecoration(
          gradient: const LinearGradient(
            begin: Alignment.topLeft,
            end: Alignment.bottomRight,
            colors: [Color(0xFF0B5A65), Color(0xFF063F47)],
          ),
          borderRadius: BorderRadius.circular(22),
        ),
        child: Padding(
          padding: const EdgeInsets.all(AppSpace.xl),
          child: MergeSemantics(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  '${s.t('grades.overall')} · $label',
                  style: theme.textTheme.titleMedium?.copyWith(
                    color: Colors.white,
                  ),
                ),
                Text(
                  '${f.decimal1(percent)}%',
                  style: theme.textTheme.displayMedium?.copyWith(
                    fontWeight: FontWeight.w700,
                    color: Colors.white,
                    fontFeatures: const [FontFeature.tabularFigures()],
                  ),
                ),
                Text(
                  s.f('student.grades.basis', {
                    'n': f.number(total),
                    'subjects': f.number(subjects.length),
                  }),
                  style: theme.textTheme.bodyMedium?.copyWith(
                    color: Colors.white.withValues(alpha: 0.8),
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

/// One subject: its figure and bar, then each mark in term order with its score out of its
/// maximum, and the total when the marks are the school's exams.
class _SubjectCard extends ConsumerWidget {
  const _SubjectCard({required this.subject, required this.wholeYear});

  final SubjectReport subject;
  final bool wholeYear;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(stringsProvider);
    final f = ref.watch(formatsProvider);
    final theme = Theme.of(context);
    final colors = theme.colorScheme;
    String n(double v) =>
        v == v.roundToDouble() ? f.number(v.round()) : f.decimal1(v);
    String markName(ReportMark m) {
      final kind = m.examKind;
      return kind == null ? m.assessment : s.t('exam.kind.$kind');
    }

    final marks = [...subject.marks];
    if (wholeYear) {
      // Term by term, keeping the exam order inside each term.
      marks.sort(
        (a, b) => (a.semesterSequence ?? 1 << 20).compareTo(
          b.semesterSequence ?? 1 << 20,
        ),
      );
    }
    final total = subject.totalScore;
    final totalMax = subject.totalMax;
    return StudentPanel(
      child: Padding(
        padding: const EdgeInsets.all(AppSpace.lg),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            MergeSemantics(
              child: Row(
                children: [
                  Expanded(
                    child: Text(
                      subject.subject,
                      style: theme.textTheme.titleMedium?.copyWith(
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                  ),
                  Text(
                    '${f.decimal1(subject.averagePercent)}%',
                    style: theme.textTheme.titleMedium?.copyWith(
                      fontWeight: FontWeight.w700,
                      fontFeatures: const [FontFeature.tabularFigures()],
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(height: AppSpace.sm),
            ClipRRect(
              borderRadius: BorderRadius.circular(3),
              child: LinearProgressIndicator(
                value: (subject.averagePercent / 100).clamp(0.0, 1.0),
                minHeight: 6,
                color: StudentWarm.of(context),
                backgroundColor: colors.outlineVariant,
              ),
            ),
            const SizedBox(height: AppSpace.sm),
            for (final m in marks)
              Padding(
                padding: const EdgeInsets.symmetric(vertical: 5),
                child: MergeSemantics(
                  child: Row(
                    children: [
                      Expanded(
                        child: Text.rich(
                          TextSpan(
                            children: [
                              TextSpan(text: markName(m)),
                              if (wholeYear && m.semesterName != null)
                                TextSpan(
                                  text: '  ${m.semesterName}',
                                  style: TextStyle(
                                    color: colors.onSurfaceVariant,
                                  ),
                                ),
                            ],
                          ),
                          style: theme.textTheme.bodyMedium,
                        ),
                      ),
                      Text(
                        s.f('grades.outOf', {
                          'score': n(m.score),
                          'max': n(m.maxScore),
                        }),
                        style: theme.textTheme.bodyMedium?.copyWith(
                          fontWeight: FontWeight.w600,
                          fontFeatures: const [FontFeature.tabularFigures()],
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            if (total != null && totalMax != null) ...[
              Divider(height: AppSpace.lg, color: colors.outlineVariant),
              Align(
                alignment: AlignmentDirectional.centerEnd,
                child: Text(
                  s.f('grades.total', {'score': n(total), 'max': n(totalMax)}),
                  style: theme.textTheme.titleSmall?.copyWith(
                    fontWeight: FontWeight.w700,
                    fontFeatures: const [FontFeature.tabularFigures()],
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
