import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../l10n/strings.dart';
import 'parent_bus_tab.dart';
import 'parent_grades_screen.dart';
import 'parent_home_screen.dart';
import 'parent_portal_providers.dart';
import 'parent_requests_screen.dart';
import 'parent_ui.dart';
import 'parent_you_screen.dart';

/// The Parent app frame (owner, 26 Dec 2026): Home, Bus, Grades, Requests and You in a floating
/// glass bar. Every tab draws its own teal top; Meetings and Documents are folders of Requests,
/// and the account lives in You.
class ParentShell extends ConsumerStatefulWidget {
  const ParentShell({super.key, this.busChildId});

  /// Start on the Bus tab for this child (a "stop is next" notification); '' keeps the child.
  final String? busChildId;

  @override
  ConsumerState<ParentShell> createState() => _ParentShellState();
}

class _ParentShellState extends ConsumerState<ParentShell> {
  late int _index = widget.busChildId == null ? 0 : 1;

  @override
  void initState() {
    super.initState();
    final child = widget.busChildId;
    if (child != null && child.isNotEmpty) {
      // Only one of this parent's own children (the school checks access on every read too).
      ref.read(childrenProvider.future).then((mine) {
        if (mounted && mine.any((c) => c.studentId == child)) {
          ref.read(selectedChildIdProvider.notifier).state = child;
        }
      }, onError: (Object _) {});
    }
  }

  static const _tabs = [
    (key: 'parent.tab.home', icon: Icons.home_outlined, selected: Icons.home_rounded),
    (key: 'bus.tab', icon: Icons.directions_bus_outlined, selected: Icons.directions_bus_rounded),
    (key: 'parent.tab.grades', icon: Icons.star_outline_rounded, selected: Icons.star_rounded),
    (key: 'parent.tab.requests', icon: Icons.description_outlined, selected: Icons.description_rounded),
    (key: 'parent.tab.you', icon: Icons.account_circle_outlined, selected: Icons.account_circle),
  ];

  void _go(int i) => setState(() => _index = i);

  void _openRequests(int folder) {
    ref.read(parentRequestsFolderProvider.notifier).state = folder;
    _go(3);
  }

  @override
  Widget build(BuildContext context) {
    final s = ref.watch(stringsProvider);
    return Scaffold(
      extendBody: true,
      body: IndexedStack(
        index: _index,
        children: [
          ParentDashboardTab(
            onOpenBus: () => _go(1),
            onOpenGrades: () => _go(2),
            onOpenRequests: _openRequests,
          ),
          ParentBusTab(active: _index == 1),
          const ParentGradesTab(),
          const ParentRequestsTab(),
          const ParentYouTab(),
        ],
      ),
      bottomNavigationBar: ParentGlassTabBar(
        index: _index,
        onSelect: _go,
        items: [for (final t in _tabs) (label: s.t(t.key), icon: t.icon, selected: t.selected)],
      ),
    );
  }
}
