import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../data/teacher/teacher_api.dart';
import '../../l10n/formats.dart';
import '../../l10n/strings.dart';
import '../shell/dashboard_widgets.dart';
import 'teacher_class_detail_screen.dart';
import 'teacher_providers.dart';

/// The teacher's timetable, one day at a time (today first), from the published plan.
/// Tapping a lesson opens that class with attendance ready for the lesson's period.
class TeacherTodayTab extends ConsumerStatefulWidget {
  const TeacherTodayTab({super.key});

  @override
  ConsumerState<TeacherTodayTab> createState() => _TeacherTodayTabState();
}

class _TeacherTodayTabState extends ConsumerState<TeacherTodayTab> {
  DateTime _day = DateTime.now();

  void _shift(int days) => setState(() => _day = _day.add(Duration(days: days)));

  bool get _isToday {
    final now = DateTime.now();
    return now.year == _day.year && now.month == _day.month && now.day == _day.day;
  }

  @override
  Widget build(BuildContext context) {
    final s = ref.watch(stringsProvider);
    final f = ref.watch(formatsProvider);
    final key = TeacherApi.isoDate(_day);
    final dayAsync = ref.watch(teacherDayProvider(key));
    final profile = ref.watch(teacherProfileProvider);
    final classes = ref.watch(myClassesProvider).valueOrNull ?? const <TeacherClass>[];

    return RefreshIndicator(
      onRefresh: () async {
        ref.invalidate(teacherDayProvider(key));
        ref.invalidate(teacherProfileProvider);
      },
      child: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          profile.maybeWhen(
            data: (p) => Padding(
              padding: const EdgeInsets.only(bottom: 12),
              child: Text(
                '${s.t('teacher.hello')} ${p.name(s.lang)}',
                style: Theme.of(context).textTheme.titleLarge,
              ),
            ),
            orElse: () => const SizedBox.shrink(),
          ),
          Row(
            children: [
              IconButton(
                tooltip: s.t('teacher.prevDay'),
                onPressed: () => _shift(-1),
                icon: const Icon(Icons.chevron_left),
              ),
              Expanded(
                child: TextButton(
                  onPressed: _isToday ? null : () => setState(() => _day = DateTime.now()),
                  child: Text(
                    _isToday ? '${s.t('teacher.today')} · ${f.date(_day)}' : f.date(_day),
                    textAlign: TextAlign.center,
                  ),
                ),
              ),
              IconButton(
                tooltip: s.t('teacher.nextDay'),
                onPressed: () => _shift(1),
                icon: const Icon(Icons.chevron_right),
              ),
            ],
          ),
          const SizedBox(height: 8),
          dayAsync.when(
            loading: () => const AsyncSection(loading: true, error: null, child: SizedBox()),
            error: (e, _) => AsyncSection(
              loading: false,
              error: e,
              onRetry: () => ref.invalidate(teacherDayProvider(key)),
              child: const SizedBox(),
            ),
            data: (day) {
              if (day.lessons.isEmpty) {
                return Padding(
                  padding: const EdgeInsets.all(24),
                  child: Text(s.t('teacher.noLessons'), textAlign: TextAlign.center),
                );
              }
              return Column(
                children: [
                  for (final l in day.lessons)
                    _LessonCard(
                      lesson: l,
                      live:
                          _isToday &&
                          day.current != null &&
                          day.current!.classNumber == l.classNumber &&
                          day.current!.sectionId == l.sectionId,
                      onTap: () {
                        final c = classes.where((c) => c.sectionId == l.sectionId).firstOrNull;
                        if (c == null) return;
                        Navigator.of(context).push(
                          MaterialPageRoute<void>(
                            builder: (_) =>
                                TeacherClassDetailScreen(teacherClass: c, period: l.classNumber),
                          ),
                        );
                      },
                    ),
                ],
              );
            },
          ),
        ],
      ),
    );
  }
}

class _LessonCard extends ConsumerWidget {
  const _LessonCard({required this.lesson, required this.live, required this.onTap});

  final TeacherLesson lesson;
  final bool live;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(stringsProvider);
    final scheme = Theme.of(context).colorScheme;
    return Card(
      color: live ? scheme.primaryContainer : null,
      child: ListTile(
        onTap: onTap,
        leading: CircleAvatar(child: Text('${lesson.classNumber}')),
        title: Text(
          lesson.subject,
          style: lesson.cancelled ? const TextStyle(decoration: TextDecoration.lineThrough) : null,
        ),
        subtitle: Text(
          [
            '${lesson.startTime}–${lesson.endTime}',
            lesson.classLabel(s.lang),
            if (lesson.locationName != null) lesson.locationName!,
            if (lesson.cancelled) s.t('teacher.cancelled'),
            if (live) s.t('teacher.now'),
          ].join(' · '),
        ),
        trailing: const Icon(Icons.chevron_right),
      ),
    );
  }
}
