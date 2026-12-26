import 'dart:ui' show ImageFilter;

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/theme/tokens.dart';
import '../../l10n/strings.dart';
import '../communication/messages_screen.dart';
import '../settings/app_lock_widgets.dart';
import '../settings/locale_toggle.dart';
import 'student_grades_screen.dart';
import 'student_home_screen.dart';
import 'student_timetable_screen.dart';
import 'student_homework_screen.dart';
import 'student_resources_screen.dart';

/// The student app frame: Today, Timetable, Homework, Grades and Study tabs in a floating
/// glass bar. Today draws its own header (and opens the bus from its bus row); the other tabs
/// get an app bar with the messages bell, the language switch and the account menu.
class StudentShell extends ConsumerStatefulWidget {
  const StudentShell({super.key});

  @override
  ConsumerState<StudentShell> createState() => _StudentShellState();
}

class _StudentShellState extends ConsumerState<StudentShell> {
  int _index = 0;

  static const _tabs = [
    (key: 'student.tab.today', icon: Icons.today_outlined, selected: Icons.today),
    (key: 'student.tab.timetable', icon: Icons.calendar_view_week_outlined, selected: Icons.calendar_view_week),
    (key: 'student.tab.homework', icon: Icons.edit_note_outlined, selected: Icons.edit_note),
    (key: 'student.tab.grades', icon: Icons.star_outline, selected: Icons.star),
    (key: 'student.tab.study', icon: Icons.menu_book_outlined, selected: Icons.menu_book),
  ];

  void _go(int i) => setState(() => _index = i);

  @override
  Widget build(BuildContext context) {
    final s = ref.watch(stringsProvider);
    return Scaffold(
      appBar: _index == 0
          ? null
          : AppBar(
              title: Text(s.t(_tabs[_index].key)),
              actions: const [
                MessagesBellButton(),
                LocaleToggleButton(),
                AccountMenuButton(),
              ],
            ),
      body: IndexedStack(
        index: _index,
        children: [
          StudentDashboardTab(onOpenHomework: () => _go(2), onOpenTimetable: () => _go(1)),
          const StudentTimetableTab(),
          const StudentHomeworkTab(),
          const StudentGradesTab(),
          const StudentResourcesTab(),
        ],
      ),
      bottomNavigationBar: _GlassTabBar(
        index: _index,
        onSelect: _go,
        items: [
          for (final t in _tabs) (label: s.t(t.key), icon: t.icon, selected: t.selected),
        ],
      ),
    );
  }
}

/// A floating, frosted capsule tab bar. The picked tab sits on a tinted pill.
class _GlassTabBar extends StatelessWidget {
  const _GlassTabBar({required this.index, required this.onSelect, required this.items});

  final int index;
  final ValueChanged<int> onSelect;
  final List<({String label, IconData icon, IconData selected})> items;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final colors = theme.colorScheme;
    final dark = theme.brightness == Brightness.dark;
    final bottom = MediaQuery.paddingOf(context).bottom;
    return Padding(
      padding: EdgeInsets.fromLTRB(AppSpace.lg, AppSpace.sm, AppSpace.lg, bottom > 0 ? bottom : AppSpace.md),
      child: DecoratedBox(
        decoration: BoxDecoration(
          borderRadius: BorderRadius.circular(999),
          boxShadow: [
            BoxShadow(color: colors.shadow.withValues(alpha: dark ? 0.4 : 0.12), blurRadius: 24, offset: const Offset(0, 8)),
          ],
        ),
        child: ClipRRect(
          borderRadius: BorderRadius.circular(999),
          child: BackdropFilter(
            filter: ImageFilter.blur(sigmaX: 20, sigmaY: 20),
            child: DecoratedBox(
              decoration: BoxDecoration(
                color: (dark ? colors.surfaceContainerHigh : colors.surface).withValues(alpha: 0.82),
                borderRadius: BorderRadius.circular(999),
                border: Border.all(color: colors.outlineVariant.withValues(alpha: 0.6)),
              ),
              child: SizedBox(
                height: 64,
                child: Row(
                  children: [
                    for (var i = 0; i < items.length; i++)
                      Expanded(child: _TabButton(item: items[i], selected: i == index, onTap: () => onSelect(i))),
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class _TabButton extends StatelessWidget {
  const _TabButton({required this.item, required this.selected, required this.onTap});

  final ({String label, IconData icon, IconData selected}) item;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final colors = theme.colorScheme;
    final dark = theme.brightness == Brightness.dark;
    final on = dark ? colors.onSurface : colors.primary;
    final color = selected ? on : colors.onSurfaceVariant;
    return Semantics(
      selected: selected,
      button: true,
      label: item.label,
      child: ExcludeSemantics(
        child: InkResponse(
          onTap: onTap,
          radius: 32,
          child: Column(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              AnimatedContainer(
                duration: MediaQuery.disableAnimationsOf(context) ? Duration.zero : const Duration(milliseconds: 220),
                padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 3),
                decoration: BoxDecoration(
                  color: selected ? colors.primaryContainer : Colors.transparent,
                  borderRadius: BorderRadius.circular(999),
                ),
                child: Icon(selected ? item.selected : item.icon, size: 24, color: color),
              ),
              const SizedBox(height: 2),
              Text(
                item.label,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: theme.textTheme.labelSmall?.copyWith(color: color, fontWeight: FontWeight.w600),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
