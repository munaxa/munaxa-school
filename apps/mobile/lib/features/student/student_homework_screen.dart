import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:intl/intl.dart' hide TextDirection;

import '../../core/theme/tokens.dart';
import '../../data/student/student_api.dart';
import '../../l10n/formats.dart';
import '../../l10n/strings.dart';
import 'student_providers.dart';
import 'student_ui.dart';

/// Days from today to [iso] (negative when it has passed), or null when it doesn't parse.
int? _daysUntil(String iso) {
  final due = DateTime.tryParse(iso);
  if (due == null) return null;
  return DateUtils.dateOnly(due).difference(DateUtils.dateOnly(DateTime.now())).inDays;
}

/// The student's homework, soonest first, in groups: late, today, tomorrow, this week, later.
class StudentHomeworkTab extends ConsumerWidget {
  const StudentHomeworkTab({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(stringsProvider);
    final f = ref.watch(formatsProvider);
    final hwAsync = ref.watch(studentHomeworkProvider);
    final items = hwAsync.valueOrNull;
    final bottom = MediaQuery.paddingOf(context).bottom;

    final groups = <(String, List<HomeworkItem>)>[];
    if (items != null) {
      final sorted = [...items]..sort((a, b) => a.dueDate.compareTo(b.dueDate));
      final buckets = <String, List<HomeworkItem>>{};
      for (final hw in sorted) {
        final d = _daysUntil(hw.dueDate);
        final key = switch (d) {
          null => 'student.hw.later',
          < 0 => 'student.hw.late',
          0 => 'student.hw.today',
          1 => 'student.hw.tomorrow',
          < 7 => 'student.hw.thisWeek',
          _ => 'student.hw.later',
        };
        buckets.putIfAbsent(key, () => []).add(hw);
      }
      for (final key in ['student.hw.late', 'student.hw.today', 'student.hw.tomorrow', 'student.hw.thisWeek', 'student.hw.later']) {
        final list = buckets[key];
        if (list != null) groups.add((s.t(key), list));
      }
    }

    return RefreshIndicator.adaptive(
      onRefresh: () async {
        ref.invalidate(studentHomeworkProvider);
        await ref.read(studentHomeworkProvider.future);
      },
      child: CustomScrollView(
        slivers: [
          SliverSafeArea(
            bottom: false,
            sliver: SliverToBoxAdapter(
              child: StudentPageHeader(
                title: s.t('student.tab.homework'),
                eyebrow: items == null || items.isEmpty
                    ? null
                    : s.f('student.hw.count', {'n': f.number(items.length)}),
              ),
            ),
          ),
          if (hwAsync.isLoading && items == null)
            const SliverToBoxAdapter(child: _Skeleton())
          else if (hwAsync.hasError && items == null)
            SliverToBoxAdapter(
              child: Padding(
                padding: const EdgeInsets.only(top: AppSpace.lg),
                child: StudentQuiet(
                  text: s.t('student.loadFailed'),
                  action: s.t('common.retry'),
                  onAction: () => ref.invalidate(studentHomeworkProvider),
                ),
              ),
            )
          else if (groups.isEmpty)
            SliverToBoxAdapter(
              child: Padding(
                padding: const EdgeInsets.only(top: AppSpace.lg),
                child: StudentQuiet(text: s.t('student.home.allDone')),
              ),
            )
          else
            for (final (title, list) in groups) ...[
              SliverToBoxAdapter(child: StudentSectionTitle(title: title)),
              SliverToBoxAdapter(
                child: StudentPanelRows(
                  children: [for (final hw in list) StudentHomeworkRow(item: hw, showDescription: true)],
                ),
              ),
            ],
          SliverPadding(padding: EdgeInsets.only(bottom: bottom + AppSpace.xxl)),
        ],
      ),
    );
  }
}

class _Skeleton extends StatelessWidget {
  const _Skeleton();

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.fromLTRB(AppSpace.lg, AppSpace.xl, AppSpace.lg, 0),
      child: Container(
        height: 200,
        decoration: BoxDecoration(
          color: Theme.of(context).colorScheme.surfaceContainerHighest,
          borderRadius: BorderRadius.circular(AppRadius.lg),
        ),
      ),
    );
  }
}

/// One homework: the subject's first letter, the title and subject, and when it is due.
class StudentHomeworkRow extends ConsumerWidget {
  const StudentHomeworkRow({super.key, required this.item, this.onTap, this.showDescription = false});

  final HomeworkItem item;
  final VoidCallback? onTap;

  /// Shows the description on its own lines (the Homework tab); otherwise it joins the subject.
  final bool showDescription;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(stringsProvider);
    final lang = ref.watch(formatsProvider).lang;
    final theme = Theme.of(context);
    final colors = theme.colorScheme;
    final due = DateTime.tryParse(item.dueDate);
    final days = _daysUntil(item.dueDate);
    final (label, urgent) = switch (days) {
      null => (item.dueDate, false),
      < 0 => (s.t('student.home.late'), true),
      0 => (s.t('student.home.dueToday'), true),
      1 => (s.t('student.home.dueTomorrow'), false),
      < 7 => (DateFormat.E(lang).format(due!), false),
      _ => (DateFormat.MMMd(lang).format(due!), false),
    };
    final description = item.description;
    final hasDescription = description != null && description.isNotEmpty;
    final subtitle = !showDescription && hasDescription ? '${item.subject} · $description' : item.subject;
    return InkWell(
      onTap: onTap,
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: AppSpace.lg, vertical: AppSpace.md),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Padding(
              padding: const EdgeInsets.only(top: 2),
              child: StudentBadge(text: item.subject.characters.first),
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
                  if (showDescription && hasDescription) ...[
                    const SizedBox(height: AppSpace.xs),
                    Text(description, style: theme.textTheme.bodyMedium),
                  ],
                ],
              ),
            ),
            const SizedBox(width: AppSpace.sm),
            StudentChip(label: label, urgent: urgent),
          ],
        ),
      ),
    );
  }
}
