import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../data/teacher/teacher_api.dart';
import '../../l10n/strings.dart';
import 'teacher_homework_panel.dart';
import 'teacher_providers.dart';
import 'teacher_ui.dart';

/// Homework across all of the teacher's classes: how much is due this week, what is waiting to
/// be checked (with how many hand-ins are marked), what is coming up and what came before.
class TeacherHomeworkTab extends ConsumerWidget {
  const TeacherHomeworkTab({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(stringsProvider);
    final homework = ref.watch(allHomeworkProvider);
    final classes = ref.watch(myClassesProvider).valueOrNull ?? const <TeacherClass>[];
    final items = homework.valueOrNull ?? const <TeacherHomework>[];

    final today = DateUtils.dateOnly(DateTime.now());
    final weekEnd = today.add(const Duration(days: 7));
    final thisWeek = items.where((h) {
      final d = DateTime.tryParse(h.dueDate);
      if (d == null) return false;
      final day = DateTime(d.year, d.month, d.day);
      return !day.isBefore(today) && day.isBefore(weekEnd);
    }).toList();
    final todayIso = TeacherApi.isoDate(today);
    int size(String id) => classes.where((c) => c.sectionId == id).firstOrNull?.studentCount ?? 0;
    final waiting = items
        .where(
          (h) =>
              h.mine &&
              h.dueDate.length >= 10 &&
              h.dueDate.substring(0, 10).compareTo(todayIso) <= 0 &&
              h.markedCount < size(h.sectionId),
        )
        .length;

    Future<void> create() async {
      if (classes.isEmpty) return;
      final picked = classes.length == 1
          ? classes.first
          : await showModalBottomSheet<TeacherClass>(
              context: context,
              showDragHandle: true,
              builder: (context) => SafeArea(
                child: ListView(
                  shrinkWrap: true,
                  padding: const EdgeInsets.fromLTRB(16, 0, 16, 16),
                  children: [
                    Padding(
                      padding: const EdgeInsets.only(bottom: 8, left: 4, right: 4),
                      child: Text(
                        s.t('teacher.pickClass'),
                        style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w700),
                      ),
                    ),
                    PanelGroup(
                      indent: 66,
                      children: [
                        for (var i = 0; i < classes.length; i++)
                          PanelRow(
                            leading: ClassBadge(
                              code: classCode(classes[i]),
                              color: TeacherColors.badges[i % TeacherColors.badges.length],
                            ),
                            title: classes[i].label(s.lang),
                            subtitle: subjectChoices(classes[i], s.lang).join(', '),
                            chevron: true,
                            onTap: () => Navigator.of(context).pop(classes[i]),
                          ),
                      ],
                    ),
                  ],
                ),
              ),
            );
      if (picked == null || !context.mounted) return;
      final created = await showNewHomeworkSheet(context, picked);
      if (created == true) {
        ref.invalidate(allHomeworkProvider);
        ref.invalidate(classHomeworkProvider(picked.sectionId));
      }
    }

    final classCount = thisWeek.map((h) => h.sectionId).toSet().length;
    return SlidingPanelPage(
      onRefresh: () async => ref.invalidate(allHomeworkProvider),
      header: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          TopBar(start: TopEyebrow(s.t('teacher.allMyClasses')), end: const TopBell()),
          TopTitle(s.t('teacher.tab.homework')),
          TopChip(
            waiting > 0
                ? s.f('teacher.waitingToCheck', {'n': '$waiting'})
                : s.t('teacher.allChecked'),
          ),
        ],
      ),
      children: [
        LeadCard(
          label: s.t('teacher.dueThisWeek'),
          value: '${thisWeek.length}',
          line: thisWeek.isEmpty ? null : s.f('teacher.inClasses', {'n': '$classCount'}),
          buttonLabel: s.t('teacher.new'),
          buttonIcon: Icons.add,
          onButton: classes.isEmpty ? null : create,
        ),
        ...homework.when(
          loading: () => const [
            Padding(
              padding: EdgeInsets.all(32),
              child: Center(child: CircularProgressIndicator()),
            ),
          ],
          error: (e, _) => [
            PanelNote(
              s.t('common.loadError'),
              retryLabel: s.t('common.retry'),
              onRetry: () => ref.invalidate(allHomeworkProvider),
            ),
          ],
          data: (list) => homeworkSections(
            context: context,
            ref: ref,
            s: s,
            items: list,
            classes: classes,
            onChanged: () => ref.invalidate(allHomeworkProvider),
          ),
        ),
      ],
    );
  }
}
