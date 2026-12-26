import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../l10n/strings.dart';
import 'teacher_account_screen.dart';
import 'teacher_classes_screen.dart';
import 'teacher_homework_tab.dart';
import 'teacher_messages_screen.dart';
import 'teacher_today_screen.dart';
import 'teacher_ui.dart';

/// The teacher app frame: Today · Classes · Homework · Messages · You, on a floating glass tab
/// bar. Every tab reads the teacher's own data only (`/teacher/*`); there is no school-wide or
/// admin view here.
class TeacherShell extends ConsumerStatefulWidget {
  const TeacherShell({super.key});

  @override
  ConsumerState<TeacherShell> createState() => _TeacherShellState();
}

class _TeacherShellState extends ConsumerState<TeacherShell> {
  int _index = 0;

  @override
  Widget build(BuildContext context) {
    final s = ref.watch(stringsProvider);
    return Scaffold(
      extendBody: true,
      backgroundColor: TeacherColors.page(context),
      body: IndexedStack(
        index: _index,
        children: const [
          TeacherTodayTab(),
          TeacherClassesTab(),
          TeacherHomeworkTab(),
          TeacherMessagesTab(),
          TeacherAccountTab(),
        ],
      ),
      bottomNavigationBar: GlassTabBar(
        index: _index,
        onSelected: (i) => setState(() => _index = i),
        tabs: [
          GlassTab(
            icon: Icons.calendar_today_outlined,
            selectedIcon: Icons.calendar_today,
            label: s.t('teacher.tab.today'),
          ),
          GlassTab(
            icon: Icons.groups_outlined,
            selectedIcon: Icons.groups,
            label: s.t('teacher.tab.classes'),
          ),
          GlassTab(
            icon: Icons.assignment_turned_in_outlined,
            selectedIcon: Icons.assignment_turned_in,
            label: s.t('teacher.tab.homework'),
          ),
          GlassTab(
            icon: Icons.chat_bubble_outline,
            selectedIcon: Icons.chat_bubble,
            label: s.t('teacher.tab.messages'),
          ),
          GlassTab(
            icon: Icons.account_circle_outlined,
            selectedIcon: Icons.account_circle,
            label: s.t('teacher.tab.account'),
          ),
        ],
      ),
    );
  }
}
