import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:munaxa_mobile/core/config/flavor.dart';
import 'package:munaxa_mobile/data/parent_portal/parent_portal_api.dart';
import 'package:munaxa_mobile/features/parent_portal/parent_portal_providers.dart';
import 'package:munaxa_mobile/features/parent_portal/parent_you_screen.dart';
import 'package:munaxa_mobile/features/settings/locale_controller.dart';

class _English extends LocaleController {
  @override
  Locale build() => const Locale('en');
}

ChildSummary _child(String id, String name) => ChildSummary.fromJson({
  'studentId': id,
  'relation': 'MOTHER',
  'isPrimary': id == 's1',
  'firstNameEn': name,
  'lastNameEn': 'Haddad',
  'firstNameAr': name,
  'lastNameAr': 'Haddad',
  'status': 'ACTIVE',
});

ChildDashboard _dash(String id, String owed) => ChildDashboard.fromJson({
  'student': {'id': id},
  'attendanceLast30Days': <String, int>{},
  'upcomingHomework': 0,
  'outstandingBalance': owed,
  'pendingLeaveRequests': 0,
  'upcomingPtmBookings': 0,
  'documentCount': 0,
  'unreadNotifications': 0,
});

void main() {
  testWidgets('Parent You: every child fees, children list does not switch child', (tester) async {
    AppConfig.init(
      const AppConfig(flavor: Flavor.parent, appName: 'Munaxa Parent', apiBaseUrl: 'http://school.test/api/v1'),
    );
    tester.view.physicalSize = const Size(1170, 4500);
    tester.view.devicePixelRatio = 3;
    addTearDown(tester.view.reset);
    final container = ProviderContainer(
      overrides: [
        localeProvider.overrideWith(_English.new),
        childrenProvider.overrideWith((ref) async => [_child('s1', 'Lina'), _child('s2', 'Omar')]),
        childDashboardForProvider.overrideWith(
          (ref, id) async => id == 's1' ? _dash('s1', '120.000') : _dash('s2', '0.000'),
        ),
      ],
    );
    addTearDown(container.dispose);
    await tester.pumpWidget(
      UncontrolledProviderScope(
        container: container,
        child: const MaterialApp(home: Scaffold(body: ParentYouTab())),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.text('Fees for Lina'), findsOneWidget);
    expect(find.text('Fees for Omar'), findsOneWidget);
    expect(find.textContaining('120.000'), findsOneWidget);
    expect(find.text('Nothing to pay'), findsOneWidget);

    expect(container.read(selectedChildIdProvider), 's1');
    await tester.tap(find.text('Omar Haddad'));
    await tester.pumpAndSettle();
    expect(container.read(selectedChildIdProvider), 's1');
  });
}
