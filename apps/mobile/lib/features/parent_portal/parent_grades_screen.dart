import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/theme/tokens.dart';
import '../../data/parent_portal/parent_portal_api.dart';
import '../../l10n/formats.dart';
import '../../l10n/strings.dart';
import '../academics/class_news_view.dart';
import '../student/student_ui.dart';
import 'parent_portal_providers.dart';
import 'parent_ui.dart';

/// The school's exams in their order in a semester.
const _examOrder = ['FIRST_MONTH', 'SECOND_MONTH', 'PARTICIPATION', 'FINAL'];

int _orderOf(GradeMark m) {
  final i = m.examKind == null ? -1 : _examOrder.indexOf(m.examKind!);
  return i < 0 ? _examOrder.length : i;
}

/// A subject's figure as the school's grade report works it out: the school's exams add up
/// (18/20 + 35/40 = 53/60); a subject with freely named marks takes their average percentage.
double subjectPercent(List<GradeMark> marks) {
  if (marks.every((m) => m.examKind != null)) {
    final max = marks.fold<double>(0, (a, m) => a + m.maxScore);
    if (max > 0) return marks.fold<double>(0, (a, m) => a + m.score) / max * 100;
  }
  return marks.fold<double>(0, (a, m) => a + m.percent) / marks.length;
}

/// Grades as Munaxa School keeps them (owner, 26 Dec 2026): each mark by the name the school
/// gave it, out of its own maximum, in exam order (first month, second month, participation,
/// final); exams the grade has turned off are left out. Subject and overall figures follow the
/// school's grade report, and marks are grouped by semester.
class ParentGradesTab extends ConsumerStatefulWidget {
  const ParentGradesTab({super.key});

  @override
  ConsumerState<ParentGradesTab> createState() => _ParentGradesTabState();
}

class _ParentGradesTabState extends ConsumerState<ParentGradesTab> {
  /// The picked semester id; null is the whole year.
  String? _semester;
  bool _picked = false;

  @override
  Widget build(BuildContext context) {
    final s = ref.watch(stringsProvider);
    final f = ref.watch(formatsProvider);
    final async = ref.watch(childGradeMarksProvider);
    final on = ref.watch(childExamKindsProvider).valueOrNull;
    final marks = (async.valueOrNull ?? const <GradeMark>[])
        .where((m) => on == null || m.examKind == null || on.contains(m.examKind))
        .toList();

    // Semesters the school named, in their order.
    final semesters = <String, ({String name, int seq})>{};
    for (final m in marks) {
      final id = m.semesterId;
      final name = m.semesterName;
      if (id != null && name != null) semesters[id] = (name: name, seq: m.semesterSequence ?? 0);
    }
    final ordered = semesters.entries.toList()..sort((a, b) => a.value.seq.compareTo(b.value.seq));
    // Open on the latest semester that has marks, until the parent picks.
    if (!_picked) _semester = ordered.isEmpty ? null : ordered.last.key;
    if (_semester != null && !semesters.containsKey(_semester)) _semester = null;

    final shown = _semester == null ? marks : marks.where((m) => m.semesterId == _semester).toList();
    final bySubject = <String, List<GradeMark>>{};
    for (final m in shown) {
      bySubject.putIfAbsent(m.subject, () => []).add(m);
    }
    for (final list in bySubject.values) {
      list.sort((a, b) => _orderOf(a).compareTo(_orderOf(b)));
    }
    final subjectAvgs = {for (final e in bySubject.entries) e.key: subjectPercent(e.value)};
    final overall = subjectAvgs.isEmpty
        ? null
        : subjectAvgs.values.fold<double>(0, (a, b) => a + b) / subjectAvgs.length;
    final periodName = _semester == null ? s.t('parent.grades.wholeYear') : semesters[_semester]!.name;

    return ParentTealPage(
      title: s.t('parent.tab.grades'),
      chip: ordered.isEmpty ? null : StudentStatusChip(text: periodName),
      onRefresh: () async {
        ref.invalidate(childGradeMarksProvider);
        ref.invalidate(childExamKindsProvider);
      },
      slivers: [
        SliverToBoxAdapter(
          child: async.when(
            loading: () => const Padding(
              padding: EdgeInsets.all(AppSpace.xxl),
              child: Center(child: CircularProgressIndicator()),
            ),
            error: (e, _) => Padding(
              padding: const EdgeInsets.only(top: AppSpace.lg),
              child: StudentQuiet(
                text: s.t('common.loadError'),
                action: s.t('common.retry'),
                onAction: () => ref.invalidate(childGradeMarksProvider),
              ),
            ),
            data: (_) => Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                const SizedBox(height: AppSpace.md),
                if (ordered.isNotEmpty)
                  Padding(
                    padding: const EdgeInsets.fromLTRB(AppSpace.lg, 0, AppSpace.lg, AppSpace.md),
                    child: SegmentedButton<String>(
                      showSelectedIcon: false,
                      segments: [
                        for (final e in ordered) ButtonSegment(value: e.key, label: Text(e.value.name)),
                        ButtonSegment(value: '', label: Text(s.t('parent.grades.wholeYear'))),
                      ],
                      selected: {_semester ?? ''},
                      onSelectionChanged: (v) => setState(() {
                        _picked = true;
                        _semester = v.first.isEmpty ? null : v.first;
                      }),
                    ),
                  ),
                if (marks.isEmpty)
                  StudentQuiet(text: s.t('grades.empty'))
                else ...[
                  ParentLeadCard(
                    label: periodName,
                    value: overall == null ? '—' : f.number(overall.round()),
                    unit: overall == null ? null : '%',
                    note: s.f('parent.grades.averageOf', {'n': f.number(subjectAvgs.length)}),
                  ),
                  StudentSectionTitle(title: s.t('parent.grades.subjects')),
                  for (final e in bySubject.entries)
                    Padding(
                      padding: const EdgeInsets.only(bottom: 10),
                      child: _SubjectCard(subject: e.key, marks: e.value, percent: subjectAvgs[e.key]!),
                    ),
                ],
              ],
            ),
          ),
        ),
      ],
    );
  }
}

class _SubjectCard extends ConsumerWidget {
  const _SubjectCard({required this.subject, required this.marks, required this.percent});

  final String subject;
  final List<GradeMark> marks;
  final double percent;

  String _n(AppFormats f, double v) => v == v.roundToDouble() ? f.number(v.round()) : f.decimal1(v);

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final f = ref.watch(formatsProvider);
    final theme = Theme.of(context);
    final colors = theme.colorScheme;
    return StudentPanel(
      child: Padding(
        padding: const EdgeInsets.fromLTRB(14, 12, 14, 14),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              children: [
                StudentBadge(text: subjectLetter(subject)),
                const SizedBox(width: 10),
                Expanded(
                  child: Text(subject, style: theme.textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w600)),
                ),
                Text(
                  '${f.number(percent.round())}%',
                  style: theme.textTheme.titleLarge?.copyWith(fontWeight: FontWeight.w700),
                ),
              ],
            ),
            const SizedBox(height: 10),
            LayoutBuilder(
              builder: (context, c) {
                final w = (c.maxWidth - 6) / 2;
                return Wrap(
                  spacing: 6,
                  runSpacing: 6,
                  children: [
                    for (final m in marks)
                      Container(
                        width: w,
                        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
                        decoration: BoxDecoration(
                          color: colors.surfaceContainerHighest.withValues(alpha: 0.7),
                          borderRadius: BorderRadius.circular(10),
                        ),
                        child: Row(
                          children: [
                            Expanded(
                              child: Text(
                                m.assessment,
                                maxLines: 2,
                                overflow: TextOverflow.ellipsis,
                                style: theme.textTheme.labelMedium?.copyWith(color: colors.onSurfaceVariant),
                              ),
                            ),
                            const SizedBox(width: 6),
                            Text.rich(
                              TextSpan(
                                children: [
                                  TextSpan(
                                    text: _n(f, m.score),
                                    style: theme.textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w700),
                                  ),
                                  TextSpan(
                                    text: '/${_n(f, m.maxScore)}',
                                    style: theme.textTheme.labelMedium?.copyWith(color: colors.onSurfaceVariant),
                                  ),
                                ],
                              ),
                            ),
                          ],
                        ),
                      ),
                  ],
                );
              },
            ),
          ],
        ),
      ),
    );
  }
}
