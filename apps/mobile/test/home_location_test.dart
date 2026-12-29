import 'package:flutter_test/flutter_test.dart';
import 'package:munaxa_mobile/data/bus/bus_api.dart';
import 'package:munaxa_mobile/features/driver/driver_students.dart';
import 'package:munaxa_mobile/l10n/strings.dart';

/// Home locations and directions (owner, 27 Dec 2026).
Map<String, dynamic> _rider(String id, String name, Map<String, dynamic> stop, String status) => {
  'studentId': id,
  'firstNameEn': name,
  'lastNameEn': 'Rider',
  'firstNameAr': 'لينا',
  'lastNameAr': 'حداد',
  'stop': stop,
  'status': status,
  'notRiding': false,
  'absentToday': false,
};

void main() {
  const en = AppStrings('en');
  const ar = AppStrings('ar');
  final square = {'id': 'stop-1', 'name': 'Square', 'sequence': 1, 'lat': 31.96, 'lng': 35.9};
  final home = {
    'id': 'home:s2',
    'name': '',
    'sequence': 2,
    'lat': 31.95,
    'lng': 35.91,
    'home': true,
  };

  test("a child with no shared stop is picked up at home, shown as the child's home", () {
    final riders = parseRiders([
      _rider('s1', 'Omar', square, 'waiting'),
      _rider('s2', 'Lina', home, 'waiting'),
    ]);
    final lina = riders[1];
    expect(lina.stop!.home, isTrue);
    expect(lina.stopId, 'home:s2');
    expect(stopLabel(en, lina.stop!), "Lina's home");
    expect(stopLabel(ar, lina.stop!), 'بيت لينا');
    expect(stopLabel(en, riders[0].stop!), 'Square');
  });

  test('the stops ahead: morning pickups not done yet, afternoon drop-offs backwards', () {
    final morning = parseRiders([
      _rider('s1', 'Omar', square, 'on'),
      _rider('s2', 'Lina', home, 'waiting'),
    ]);
    expect(stopsAhead(morning, 0, const {}).map((s) => s.id), ['home:s2']);

    final afternoon = parseRiders([
      _rider('s1', 'Omar', square, 'on'),
      _rider('s2', 'Lina', home, 'on'),
    ]);
    expect(stopsAhead(afternoon, 1, const {}).map((s) => s.id), ['home:s2', 'stop-1']);
    expect(stopsAhead(afternoon, 1, {'home:s2'}).map((s) => s.id), ['stop-1']);
  });

  test('reads a road path leg as (lat, lng) points', () {
    final leg = RouteLeg.fromJson({
      'to': 'home:s2',
      'distanceMetres': 1200,
      'durationSeconds': 260,
      'path': [
        [35.91, 31.95],
        [35.92, 31.96],
      ],
    });
    expect(leg.path.first, (31.95, 35.91));
    expect(leg.distanceMetres, 1200);
  });

  test("reads a home and the school's 2 km limit", () {
    final h = HomeLocation.fromJson({
      'lat': 31.95,
      'lng': 35.91,
      'anchor': {'lat': 31.94, 'lng': 35.9},
      'confirmed': true,
      'source': 'PARENT',
      'maxMoveMetres': 2000,
    });
    expect(h.hasAnchor, isTrue);
    expect(h.byParent, isTrue);
    expect(h.maxMoveMetres, 2000);
    expect(h.hasPending, isFalse);
  });

  test("reads a parent's change waiting for the school", () {
    final h = HomeLocation.fromJson({
      'lat': 31.95,
      'lng': 35.91,
      'confirmed': true,
      'source': 'OFFICE',
      'pending': {
        'lat': 31.96,
        'lng': 35.91,
        'requestedAt': '2026-12-29T20:00:00Z',
        'metres': 1112,
      },
    });
    expect(h.hasPending, isTrue);
    expect(h.lat, 31.95);
    expect(h.pendingLat, 31.96);
  });
}
