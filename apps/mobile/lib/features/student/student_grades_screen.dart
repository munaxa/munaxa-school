import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/theme/tokens.dart';
import '../../l10n/formats.dart';
import '../../l10n/strings.dart';
import 'student_providers.dart';
import 'student_ui.dart';

/// The student's own grades: the overall average as the one big figure, then each subject
/// with its average, a bar, and how many assessments it rests on.
class StudentGradesTab extends ConsumerWidget {
  const StudentGradesTab({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(stringsProvider);
    final f = ref.watch(formatsProvider);
    final theme = Theme.of(context);
    final colors = theme.colorScheme;
    final async = ref.watch(studentGradeReportProvider);
    final report = async.valueOrNull;
    final subjects = [...?report?.subjects]
      ..sort((a, b) => b.averagePercent.compareTo(a.averagePercent));
    final total = subjects.fold<int>(0, (n, x) => n + x.count);

    return StudentTealPage(
      title: s.t('student.tab.grades'),
      onRefresh: () async {
        ref.invalidate(studentGradeReportProvider);
        await ref.read(studentGradeReportProvider.future);
      },
      slivers: [
        if (async.isLoading && report == null)
          const SliverToBoxAdapter(child: SizedBox(height: 240))
        else if (async.hasError && report == null)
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
        else if (subjects.isEmpty)
          SliverToBoxAdapter(
            child: Padding(
              padding: const EdgeInsets.only(top: AppSpace.lg),
              child: StudentQuiet(text: s.t('grades.empty')),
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
              child: DecoratedBox(
                // The one dark teal lead card, as in the Parent app.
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
                          s.t('grades.overall'),
                          style: theme.textTheme.titleMedium?.copyWith(
                            color: Colors.white,
                          ),
                        ),
                        Text(
                          '${f.decimal1(report!.overallPercent)}%',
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
            ),
          ),
          SliverToBoxAdapter(
            child: StudentSectionTitle(title: s.t('grades.subjects')),
          ),
          SliverToBoxAdapter(
            child: StudentPanelRows(
              indent: AppSpace.lg,
              children: [
                for (final sub in subjects)
                  Padding(
                    padding: const EdgeInsets.symmetric(
                      horizontal: AppSpace.lg,
                      vertical: AppSpace.md,
                    ),
                    child: MergeSemantics(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Row(
                            children: [
                              Expanded(
                                child: Text(
                                  sub.subject,
                                  style: theme.textTheme.titleMedium?.copyWith(
                                    fontWeight: FontWeight.w600,
                                  ),
                                ),
                              ),
                              Text(
                                '${f.decimal1(sub.averagePercent)}%',
                                style: theme.textTheme.titleMedium?.copyWith(
                                  fontWeight: FontWeight.w700,
                                  fontFeatures: const [
                                    FontFeature.tabularFigures(),
                                  ],
                                ),
                              ),
                            ],
                          ),
                          const SizedBox(height: AppSpace.sm),
                          ClipRRect(
                            borderRadius: BorderRadius.circular(3),
                            child: LinearProgressIndicator(
                              value: (sub.averagePercent / 100).clamp(0.0, 1.0),
                              minHeight: 6,
                              color: StudentWarm.of(context),
                              backgroundColor: colors.outlineVariant,
                            ),
                          ),
                          const SizedBox(height: AppSpace.xs),
                          Text(
                            '${f.number(sub.count)} ${s.t('grades.assessments')}',
                            style: theme.textTheme.bodySmall?.copyWith(
                              color: colors.onSurfaceVariant,
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
              ],
            ),
          ),
        ],
      ],
    );
  }
}
