import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/theme/tokens.dart';
import '../../l10n/strings.dart';
import '../bus/family_bus_tab.dart';
import 'parent_bus_day.dart';
import 'parent_home_location.dart';
import 'parent_portal_providers.dart';
import 'parent_ui.dart';

/// The Bus tab: the teal top with the child's name, and the live bus map with its status card
/// on the panel. It asks for a new position only while it is the visible tab ([active]).
class ParentBusTab extends ConsumerWidget {
  const ParentBusTab({super.key, required this.active, this.now});

  final bool active;

  /// Fixed clock for tests and screenshots.
  final DateTime? now;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(stringsProvider);
    final studentId = ref.watch(selectedChildIdProvider);
    final height = MediaQuery.sizeOf(context).height;
    return ParentTealPage(
      title: s.t('bus.tab'),
      onRefresh: () async {
        if (studentId == null) return;
        ref
          ..invalidate(childBusTodayProvider(studentId))
          ..invalidate(childBusSkipsProvider(studentId))
          ..invalidate(childHomeProvider(studentId));
      },
      slivers: [
        SliverToBoxAdapter(
          child: Padding(
            padding: const EdgeInsets.fromLTRB(AppSpace.lg, AppSpace.md, AppSpace.lg, 0),
            child: ClipRRect(
              borderRadius: BorderRadius.circular(22),
              child: SizedBox(
                height: (height * 0.62).clamp(420.0, 640.0),
                child: studentId == null
                    ? const Center(child: CircularProgressIndicator())
                    : FamilyBusTab(
                        active: active,
                        bottomSafeArea: false,
                        loaderKey: studentId,
                        loader: (api) => api.childBus(studentId),
                      ),
              ),
            ),
          ),
        ),
        // Lina today, and the days she will not ride (owner, 26 Dec 2026).
        if (studentId != null)
          SliverToBoxAdapter(child: ParentBusDaySection(studentId: studentId, now: now)),
        // Where the child lives; the parent can send or move it (owner, 27 Dec 2026).
        if (studentId != null) SliverToBoxAdapter(child: ParentHomeSection(studentId: studentId)),
      ],
    );
  }
}
