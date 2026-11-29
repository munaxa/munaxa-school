import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../l10n/strings.dart';
import '../shell/dashboard_widgets.dart';
import 'teacher_class_detail_screen.dart';
import 'teacher_providers.dart';

/// "My classes": only the classes this teacher teaches, each opening attendance, homework,
/// grades and a class message.
class TeacherClassesTab extends ConsumerWidget {
  const TeacherClassesTab({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(stringsProvider);
    final classes = ref.watch(myClassesProvider);

    return RefreshIndicator(
      onRefresh: () async => ref.invalidate(myClassesProvider),
      child: classes.when(
        loading: () =>
            ListView(children: const [AsyncSection(loading: true, error: null, child: SizedBox())]),
        error: (e, _) => ListView(
          children: [
            AsyncSection(
              loading: false,
              error: e,
              onRetry: () => ref.invalidate(myClassesProvider),
              child: const SizedBox(),
            ),
          ],
        ),
        data: (items) {
          if (items.isEmpty) {
            return ListView(
              padding: const EdgeInsets.all(24),
              children: [Text(s.t('teacher.noClasses'), textAlign: TextAlign.center)],
            );
          }
          return ListView(
            padding: const EdgeInsets.all(16),
            children: [
              for (final c in items)
                Card(
                  child: ListTile(
                    leading: const CircleAvatar(child: Icon(Icons.groups_outlined)),
                    title: Text(c.label(s.lang)),
                    subtitle: Text(
                      [
                        '${c.studentCount} ${s.t('teacher.students')}',
                        if (c.anySubject)
                          s.t('teacher.classTeacher')
                        else
                          subjectChoices(c, s.lang).join(', '),
                      ].join(' · '),
                    ),
                    trailing: const Icon(Icons.chevron_right),
                    onTap: () => Navigator.of(context).push(
                      MaterialPageRoute<void>(
                        builder: (_) => TeacherClassDetailScreen(teacherClass: c),
                      ),
                    ),
                  ),
                ),
            ],
          );
        },
      ),
    );
  }
}
