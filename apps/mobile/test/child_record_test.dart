import 'package:flutter_test/flutter_test.dart';
import 'package:munaxa_mobile/data/academics/child_record_api.dart';

void main() {
  test('groups attendance marks into days, newest first, the whole-day mark winning', () {
    final days = attendanceDays([
      {'date': '2026-12-20T00:00:00.000Z', 'classNumber': 1, 'status': 'PRESENT'},
      {'date': '2026-12-20T00:00:00.000Z', 'classNumber': 2, 'status': 'LATE'},
      {'date': '2026-12-21T00:00:00.000Z', 'classNumber': 0, 'status': 'EXCUSED'},
      {'date': '2026-12-21T00:00:00.000Z', 'classNumber': 3, 'status': 'ABSENT'},
      {'date': '2026-12-22T00:00:00.000Z', 'classNumber': 1, 'status': 'ABSENT'},
    ]);
    expect(days.map((d) => d.date.day), [22, 21, 20]);
    expect(days.map((d) => d.status), ['ABSENT', 'EXCUSED', 'LATE']);
    expect(days.last.classes, {1: 'PRESENT', 2: 'LATE'});
  });
}
