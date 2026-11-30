import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../l10n/strings.dart';
import '../settings/locale_toggle.dart';
import 'teacher_account_screen.dart';
import 'teacher_classes_screen.dart';
import 'teacher_messages_screen.dart';
import 'teacher_today_screen.dart';

/// The teacher app frame: timetable · my classes · messages · account. Every tab reads the
/// teacher's own data only (`/teacher/*`); there is no school-wide or admin view here.
class TeacherShell extends ConsumerStatefulWidget {
  const TeacherShell({super.key});

  @override
  ConsumerState<TeacherShell> createState() => _TeacherShellState();
}

class _TeacherShellState extends ConsumerState<TeacherShell> {
  int _index = 0;

  static const _titleKeys = [
    'teacher.tab.today',
    'teacher.tab.classes',
    'teacher.tab.messages',
    'teacher.tab.account',
  ];

  @override
  Widget build(BuildContext context) {
    final s = ref.watch(stringsProvider);
    return Scaffold(
      appBar: AppBar(title: Text(s.t(_titleKeys[_index])), actions: const [LocaleToggleButton()]),
      body: IndexedStack(
        index: _index,
        children: const [
          TeacherTodayTab(),
          TeacherClassesTab(),
          TeacherMessagesTab(),
          TeacherAccountTab(),
        ],
      ),
      bottomNavigationBar: NavigationBar(
        selectedIndex: _index,
        onDestinationSelected: (i) => setState(() => _index = i),
        destinations: [
          NavigationDestination(
            icon: const Icon(Icons.calendar_view_day_outlined),
            label: s.t('teacher.tab.today'),
          ),
          NavigationDestination(
            icon: const Icon(Icons.groups_outlined),
            label: s.t('teacher.tab.classes'),
          ),
          NavigationDestination(
            icon: const Icon(Icons.forum_outlined),
            label: s.t('teacher.tab.messages'),
          ),
          NavigationDestination(
            icon: const Icon(Icons.person_outline),
            label: s.t('teacher.tab.account'),
          ),
        ],
      ),
    );
  }
}
