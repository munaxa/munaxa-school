import 'package:flutter_test/flutter_test.dart';
import 'package:munaxa_mobile/features/bus/bus_map.dart';

void main() {
  test('the bus map uses Munaxa\'s own map, by theme and language', () {
    expect(
      mapStyleUrl(dark: false, languageCode: 'en'),
      'https://maps.munaxa.com/styles/light-en.json',
    );
    expect(
      mapStyleUrl(dark: true, languageCode: 'ar'),
      'https://maps.munaxa.com/styles/dark-ar.json',
    );
    // Any other language falls back to English labels.
    expect(
      mapStyleUrl(dark: false, languageCode: 'fr'),
      'https://maps.munaxa.com/styles/light-en.json',
    );
  });
}
