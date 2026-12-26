import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../l10n/strings.dart';
import '../communication/messages_screen.dart';
import '../settings/app_lock_widgets.dart';
import '../settings/locale_toggle.dart';
import 'student_grades_screen.dart';
import 'student_home_screen.dart';
import 'student_timetable_screen.dart';
import 'student_homework_screen.dart';
import 'student_resources_screen.dart';
import '../bus/family_bus_tab.dart';

/// The student app frame: app bar (sign-out) over the dashboard / timetable /
/// homework / resources tabs.
class StudentShell extends ConsumerStatefulWidget {
  const StudentShell({super.key});

  @override
  ConsumerState<StudentShell> createState() => _StudentShellState();
}

class _StudentShellState extends ConsumerState<StudentShell> {
  int _index = 0;

  static const _titleKeys = [
    'student.tab.home',
    'bus.tab',
    'student.tab.timetable',
    'student.tab.homework',
    'student.tab.resources',
    'student.tab.grades',
  ];

  @override
  Widget build(BuildContext context) {
    final s = ref.watch(stringsProvider);
    return Scaffold(
      // My day draws its own large-title header (with the same buttons).
      appBar: _index == 0
          ? null
          : AppBar(
              title: Text(s.t(_titleKeys[_index])),
              actions: [
                const MessagesBellButton(),
                const LocaleToggleButton(),
                const AccountMenuButton(),
              ],
            ),
      body: SafeArea(
        top: _index != 0,
        bottom: false,
        child: IndexedStack(
        index: _index,
        children: [
          StudentDashboardTab(
            onOpenHomework: () => setState(() => _index = 3),
            onOpenTimetable: () => setState(() => _index = 2),
          ),
          FamilyBusTab(active: _index == 1, loaderKey: 'me', loader: (api) => api.myBus()),
          const StudentTimetableTab(),
          const StudentHomeworkTab(),
          const StudentResourcesTab(),
          const StudentGradesTab(),
        ],
        ),
      ),
      bottomNavigationBar: NavigationBar(
        // Six tabs: only the open tab shows its name, so none is cut off.
        labelBehavior: NavigationDestinationLabelBehavior.onlyShowSelected,
        selectedIndex: _index,
        onDestinationSelected: (i) => setState(() => _index = i),
        destinations: [
          NavigationDestination(
            icon: const Icon(Icons.dashboard_outlined),
            label: s.t('student.tab.home'),
          ),
          NavigationDestination(
            icon: const Icon(Icons.directions_bus_outlined),
            label: s.t('bus.tab'),
          ),
          NavigationDestination(
            icon: const Icon(Icons.calendar_today_outlined),
            label: s.t('student.tab.timetable'),
          ),
          NavigationDestination(
            icon: const Icon(Icons.assignment_outlined),
            label: s.t('student.tab.homework'),
          ),
          NavigationDestination(
            icon: const Icon(Icons.school_outlined),
            label: s.t('student.tab.resources'),
          ),
          NavigationDestination(
            icon: const Icon(Icons.grade_outlined),
            label: s.t('student.tab.grades'),
          ),
        ],
      ),
    );
  }
}
