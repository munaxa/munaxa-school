import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../data/teacher/teacher_api.dart';
import '../../l10n/strings.dart';
import 'teacher_class_detail_screen.dart';
import 'teacher_providers.dart';
import 'teacher_ui.dart';

/// Classes: one card per class the teacher teaches (section, students, the teacher's subjects,
/// the next lesson today), each opening the class page.
class TeacherClassesTab extends ConsumerWidget {
  const TeacherClassesTab({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(stringsProvider);
    final classes = ref.watch(myClassesProvider);
    final items = classes.valueOrNull ?? const <TeacherClass>[];
    final today = ref.watch(teacherDayProvider(TeacherApi.isoDate(DateTime.now()))).valueOrNull;
    final students = items.fold<int>(0, (sum, c) => sum + c.studentCount);

    final children = <Widget>[];
    if (classes.isLoading && classes.valueOrNull == null) {
      children.add(
        const Padding(
          padding: EdgeInsets.all(32),
          child: Center(child: CircularProgressIndicator()),
        ),
      );
    } else if (classes.hasError && classes.valueOrNull == null) {
      children.add(
        PanelNote(
          s.t('common.loadError'),
          retryLabel: s.t('common.retry'),
          onRetry: () => ref.invalidate(myClassesProvider),
        ),
      );
    } else if (items.isEmpty) {
      children.add(PanelNote(s.t('teacher.noClasses')));
    } else {
      final now = TimeOfDay.now();
      final nowMin = now.hour * 60 + now.minute;
      for (var i = 0; i < items.length; i++) {
        final c = items[i];
        final next = today?.lessons.where((l) {
          if (l.sectionId != c.sectionId || l.cancelled) return false;
          final m = RegExp(r'^(\d{1,2}):(\d{2})').firstMatch(l.endTime);
          return m == null || int.parse(m.group(1)!) * 60 + int.parse(m.group(2)!) > nowMin;
        }).firstOrNull;
        children.add(
          Padding(
            padding: const EdgeInsets.only(bottom: 12),
            child: _ClassCard(
              teacherClass: c,
              color: TeacherColors.badges[i % TeacherColors.badges.length],
              nextLine: next == null
                  ? null
                  : s.f('teacher.nextToday', {'time': next.startTime, 'subject': next.subject}),
              onTap: () => Navigator.of(context).push(
                MaterialPageRoute<void>(builder: (_) => TeacherClassDetailScreen(teacherClass: c)),
              ),
            ),
          ),
        );
      }
    }

    return SlidingPanelPage(
      onRefresh: () async => ref.invalidate(myClassesProvider),
      header: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const TopBar(start: SizedBox(), end: TopBell()),
          TopTitle(s.t('teacher.tab.classes')),
          if (items.isNotEmpty)
            TopChip(s.f('teacher.classesChip', {'n': '${items.length}', 'students': '$students'})),
        ],
      ),
      children: children,
    );
  }
}

class _ClassCard extends ConsumerWidget {
  const _ClassCard({
    required this.teacherClass,
    required this.color,
    required this.onTap,
    this.nextLine,
  });

  final TeacherClass teacherClass;
  final Color color;
  final VoidCallback onTap;
  final String? nextLine;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(stringsProvider);
    final c = teacherClass;
    final subjects = subjectChoices(c, s.lang);
    final muted = TeacherColors.muted(context);
    return Material(
      color: TeacherColors.cell(context),
      borderRadius: BorderRadius.circular(22),
      clipBehavior: Clip.antiAlias,
      child: InkWell(
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.fromLTRB(16, 14, 12, 14),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  ClassBadge(code: classCode(c), color: color, size: 54),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          c.label(s.lang),
                          style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w600),
                        ),
                        Text(
                          s.f('teacher.studentCount', {'n': '${c.studentCount}'}),
                          style: TextStyle(fontSize: 15, color: muted),
                        ),
                      ],
                    ),
                  ),
                  if (c.anySubject) StatusWord(s.t('teacher.classTeacher'), tone: StatusTone.warn),
                  Icon(
                    Directionality.of(context) == TextDirection.rtl
                        ? Icons.chevron_left
                        : Icons.chevron_right,
                    color: muted.withValues(alpha: 0.6),
                  ),
                ],
              ),
              if (subjects.isNotEmpty) ...[
                const SizedBox(height: 12),
                Wrap(
                  spacing: 6,
                  runSpacing: 6,
                  children: [
                    for (final sub in subjects)
                      Container(
                        padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 5),
                        decoration: BoxDecoration(
                          color: TeacherColors.fill(context),
                          borderRadius: BorderRadius.circular(12),
                        ),
                        child: Text(
                          sub,
                          style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w500),
                        ),
                      ),
                  ],
                ),
              ],
              if (nextLine != null) ...[
                const SizedBox(height: 10),
                Divider(height: 0.5, thickness: 0.5, color: TeacherColors.separator(context)),
                const SizedBox(height: 10),
                Row(
                  children: [
                    Icon(Icons.calendar_today_outlined, size: 15, color: muted),
                    const SizedBox(width: 6),
                    Expanded(
                      child: Text(
                        nextLine!,
                        style: TextStyle(fontSize: 14, fontWeight: FontWeight.w500, color: muted),
                      ),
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
