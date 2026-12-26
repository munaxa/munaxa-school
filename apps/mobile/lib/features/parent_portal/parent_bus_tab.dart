import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/theme/tokens.dart';
import '../../l10n/strings.dart';
import '../bus/family_bus_tab.dart';
import 'parent_portal_providers.dart';
import 'parent_ui.dart';

/// The Bus tab: the teal top with the child's name, and the live bus map with its status card
/// on the panel. It asks for a new position only while it is the visible tab ([active]).
class ParentBusTab extends ConsumerWidget {
  const ParentBusTab({super.key, required this.active});

  final bool active;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(stringsProvider);
    final studentId = ref.watch(selectedChildIdProvider);
    final height = MediaQuery.sizeOf(context).height;
    return ParentTealPage(
      title: s.t('bus.tab'),
      onRefresh: () async {},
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
                        loaderKey: studentId,
                        loader: (api) => api.childBus(studentId),
                      ),
              ),
            ),
          ),
        ),
      ],
    );
  }
}
