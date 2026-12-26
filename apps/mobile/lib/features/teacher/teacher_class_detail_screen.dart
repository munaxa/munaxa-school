import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../data/teacher/teacher_api.dart';
import '../../l10n/strings.dart';
import 'teacher_attendance_panel.dart';
import 'teacher_behaviour_panel.dart';
import 'teacher_grades_panel.dart';
import 'teacher_homework_panel.dart';
import 'teacher_message_compose.dart';
import 'teacher_ui.dart';

/// One of the teacher's classes: a teal top (back to Classes, the class, its size, and a button
/// to message the class) and folder tabs for Attendance, Homework, Marks and Behaviour.
class TeacherClassDetailScreen extends ConsumerStatefulWidget {
  const TeacherClassDetailScreen({
    super.key,
    required this.teacherClass,
    this.period,
    this.date,
    this.initialTab = 0,
  });

  final TeacherClass teacherClass;
  final int? period;
  final DateTime? date;
  final int initialTab;

  @override
  ConsumerState<TeacherClassDetailScreen> createState() => _TeacherClassDetailScreenState();
}

class _TeacherClassDetailScreenState extends ConsumerState<TeacherClassDetailScreen> {
  late int _tab = widget.initialTab;

  @override
  Widget build(BuildContext context) {
    final s = ref.watch(stringsProvider);
    final c = widget.teacherClass;
    final top = MediaQuery.paddingOf(context).top;
    final rtl = Directionality.of(context) == TextDirection.rtl;
    final bodies = [
      TeacherAttendancePanel(
        sectionId: c.sectionId,
        initialPeriod: widget.period,
        initialDate: widget.date,
      ),
      TeacherHomeworkPanel(teacherClass: c),
      TeacherGradesPanel(teacherClass: c),
      TeacherBehaviourPanel(teacherClass: c),
    ];
    return Scaffold(
      backgroundColor: TeacherColors.page(context),
      body: Stack(
        children: [
          const TealTopBackground(height: 320),
          Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Padding(
                padding: EdgeInsets.fromLTRB(12, top + 4, 20, 18),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    TopBar(
                      start: Align(
                        alignment: AlignmentDirectional.centerStart,
                        child: TextButton.icon(
                          onPressed: () => Navigator.of(context).maybePop(),
                          style: TextButton.styleFrom(foregroundColor: Colors.white),
                          icon: Icon(rtl ? Icons.chevron_right : Icons.chevron_left, size: 22),
                          label: Text(
                            s.t('teacher.tab.classes'),
                            style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w600),
                          ),
                        ),
                      ),
                      end: GlassIconButton(
                        icon: Icons.campaign_outlined,
                        tooltip: s.t('teacher.messageClass'),
                        onPressed: () => Navigator.of(context).push(
                          MaterialPageRoute<void>(
                            builder: (_) => TeacherMessageCompose(initialClass: c),
                          ),
                        ),
                      ),
                    ),
                    Padding(
                      padding: const EdgeInsetsDirectional.only(start: 8),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          TopTitle(c.label(s.lang)),
                          TopChip(
                            [
                              s.f('teacher.studentCount', {'n': '${c.studentCount}'}),
                              if (c.anySubject) s.t('teacher.classTeacher'),
                            ].join(' · '),
                          ),
                        ],
                      ),
                    ),
                  ],
                ),
              ),
              Expanded(
                child: Container(
                  decoration: BoxDecoration(
                    color: TeacherColors.page(context),
                    borderRadius: const BorderRadius.vertical(top: Radius.circular(28)),
                  ),
                  padding: const EdgeInsets.only(top: 10),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      const PanelGrabber(),
                      Padding(
                        padding: const EdgeInsets.symmetric(horizontal: 16),
                        child: FolderTabs(
                          labels: [
                            s.t('teacher.attendance'),
                            s.t('teacher.homework'),
                            s.t('teacher.marks'),
                            s.t('teacher.behaviour'),
                          ],
                          index: _tab,
                          onSelected: (i) => setState(() => _tab = i),
                        ),
                      ),
                      Expanded(
                        child: IndexedStack(index: _tab, children: bodies),
                      ),
                    ],
                  ),
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }
}
