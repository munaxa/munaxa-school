import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../data/teacher/teacher_api.dart';
import '../../l10n/strings.dart';
import 'teacher_attendance_panel.dart';
import 'teacher_grades_panel.dart';
import 'teacher_homework_panel.dart';
import 'teacher_message_compose.dart';

/// One of the teacher's classes: attendance · homework · grades, plus a class message.
class TeacherClassDetailScreen extends ConsumerWidget {
  const TeacherClassDetailScreen({super.key, required this.teacherClass, this.period});

  final TeacherClass teacherClass;

  /// The lesson's period when opened from the timetable (attendance starts there).
  final int? period;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(stringsProvider);
    return DefaultTabController(
      length: 3,
      child: Scaffold(
        appBar: AppBar(
          title: Text(teacherClass.label(s.lang)),
          actions: [
            IconButton(
              tooltip: s.t('teacher.messageClass'),
              icon: const Icon(Icons.campaign_outlined),
              onPressed: () => Navigator.of(context).push(
                MaterialPageRoute<void>(
                  builder: (_) => TeacherMessageCompose(initialClass: teacherClass),
                ),
              ),
            ),
          ],
          bottom: TabBar(
            tabs: [
              Tab(text: s.t('teacher.attendance')),
              Tab(text: s.t('teacher.homework')),
              Tab(text: s.t('teacher.grades')),
            ],
          ),
        ),
        body: TabBarView(
          children: [
            TeacherAttendancePanel(sectionId: teacherClass.sectionId, initialPeriod: period),
            TeacherHomeworkPanel(teacherClass: teacherClass),
            TeacherGradesPanel(teacherClass: teacherClass),
          ],
        ),
      ),
    );
  }
}
