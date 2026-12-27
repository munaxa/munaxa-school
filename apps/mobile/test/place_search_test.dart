import 'package:flutter_test/flutter_test.dart';
import 'package:munaxa_mobile/features/bus/place_search.dart';

final _rows = [
  ['c', 'عمّان', 'Amman', 35.93, 31.95, -1],
  ['a', 'الصويفية', 'Sweifieh', 35.866, 31.958, 0],
  ['a', 'خلدا', '', 35.84, 31.99, 0],
  ['s', 'شارع مكة المكرمة', 'Makkah Al-Mukarramah Street', 35.866, 31.974, 2],
  ['l', 'مكة مول', 'Mecca Mall', 35.861, 31.976, 2],
  ['s', 'دوار خلدا', 'Khalda Circle', 35.85, 31.995, 2],
  ['a', 'مخيم إربد', 'Irbid camp', 35.85, 32.55, 7],
  ['c', 'إربد', 'Irbid', 35.85, 32.55, -1],
];
final _index = PlaceIndex.fromJson({'format': 1, 'rows': _rows});

void main() {
  test('folds Arabic letter forms, diacritics and digits', () {
    expect(normalizePlaceText('عمّان'), 'عمان');
    expect(normalizePlaceText('مدرسة الأمل ١٢'), 'مدرسه الامل 12');
    expect(normalizePlaceText('Al-Mukarramah'), 'al mukarramah');
    expect(placeWords('الصويفية'), ['صويفيه']);
  });

  test('finds an area in Arabic, with or without "al", and in English', () {
    final hit = _index.search('صويفية', 'ar').first;
    expect([hit.name, hit.area, hit.zoom], ['الصويفية', 'عمّان', 15.0]);
    expect(_index.search('الصويف', 'ar').first.name, 'الصويفية');
    final en = _index.search('sweif', 'en').first;
    expect([en.name, en.area], ['Sweifieh', 'Amman']);
  });

  test('needs every word typed and ranks areas before streets', () {
    expect(_index.search('خلدا', 'ar').map((h) => h.name), ['خلدا', 'دوار خلدا']);
    expect(_index.search('مكة مول', 'en').map((h) => h.name), ['Mecca Mall']);
  });

  test('puts the whole name typed before longer names', () {
    final hits = _index.search('irbid', 'en');
    expect(hits.map((h) => h.name), ['Irbid', 'Irbid camp']);
    expect(hits[1].area, 'Irbid');
  });

  test('shows the other language when a place has no name in this one', () {
    final hit = _index.search('خلدا', 'en').first;
    expect([hit.name, hit.area], ['خلدا', 'Amman']);
  });

  test('ignores one letter and refuses an unknown file', () {
    expect(_index.search('م', 'ar'), isEmpty);
    expect(() => PlaceIndex.fromJson({'format': 2, 'rows': []}), throwsFormatException);
  });
}
