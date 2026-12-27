import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'bus_map.dart';

/// Map search over Munaxa's own place list (owner, 27 Dec 2026): areas, towns, streets and
/// landmarks with Arabic and English names, published with the map as
/// `styles/places-jordan-v1.json` on maps.munaxa.com. The list is searched on the phone, so nothing
/// typed is sent anywhere. Same rules as the office (packages/utils/src/place-search.ts).

/// `c` town, `a` area, `s` street, `l` landmark.
enum PlaceKind { town, area, street, landmark }

PlaceKind? _kind(String k) => switch (k) {
  'c' => PlaceKind.town,
  'a' => PlaceKind.area,
  's' => PlaceKind.street,
  'l' => PlaceKind.landmark,
  _ => null,
};

const _zoom = {
  PlaceKind.town: 13.0,
  PlaceKind.area: 15.0,
  PlaceKind.street: 16.0,
  PlaceKind.landmark: 17.0,
};
const _rank = {PlaceKind.area: 0, PlaceKind.town: 1, PlaceKind.landmark: 2, PlaceKind.street: 3};

class PlaceHit {
  const PlaceHit({
    required this.kind,
    required this.name,
    required this.area,
    required this.lat,
    required this.lng,
    required this.zoom,
  });

  final PlaceKind kind;

  /// In the app's language when the place has a name in it, otherwise in the other.
  final String name;

  /// The area or town it is in (empty when none).
  final String area;
  final double lat;
  final double lng;
  final double zoom;
}

/// Lower case, Arabic without diacritics or tatweel and with one form of alef, yaa, taa marbuta
/// and hamza seats; Arabic-Indic digits as 0-9; anything not a letter or digit is a space.
String normalizePlaceText(String text) {
  final s = text
      .toLowerCase()
      .replaceAll(RegExp('[\u064B-\u065F\u0670\u0640]'), '')
      .replaceAll(RegExp('[أإآٱ]'), 'ا')
      .replaceAll('ى', 'ي')
      .replaceAll('ة', 'ه')
      .replaceAll('ؤ', 'و')
      .replaceAll('ئ', 'ي')
      .replaceAllMapped(
        RegExp('[\u0660-\u0669]'),
        (m) => String.fromCharCode(m[0]!.codeUnitAt(0) - 0x0660 + 0x30),
      )
      .replaceAll(RegExp(r'[^\p{L}\p{N}]+', unicode: true), ' ');
  return s.trim();
}

/// Words of a name or query; "ال" at the start of an Arabic word is dropped.
List<String> placeWords(String text) => [
  for (final w in normalizePlaceText(text).split(' '))
    if (w.isNotEmpty) w.length > 3 && w.startsWith('ال') ? w.substring(2) : w,
];

class _Entry {
  _Entry(this.row, this.kind, this.words, this.arCount, this.enCount);
  final List<dynamic> row;
  final PlaceKind kind;
  final List<String> words;
  final int arCount;
  final int enCount;
}

class PlaceIndex {
  PlaceIndex(this._rows) {
    for (final row in _rows) {
      final kind = _kind(row[0] as String);
      if (kind == null) continue;
      final ar = placeWords(row[1] as String);
      final en = placeWords(row[2] as String);
      _entries.add(_Entry(row, kind, [...ar, ...en], ar.length, en.length));
    }
  }

  /// Reads the file, or throws when it is not one this app understands.
  factory PlaceIndex.fromJson(Object? json) {
    if (json is! Map || json['format'] != 1 || json['rows'] is! List) {
      throw const FormatException('Unknown place list format');
    }
    return PlaceIndex([for (final r in json['rows'] as List) r as List<dynamic>]);
  }

  final List<List<dynamic>> _rows;
  final _entries = <_Entry>[];

  int get size => _entries.length;

  /// Places whose words start with every word typed, best first. At most [limit].
  List<PlaceHit> search(String query, String language, {int limit = 8}) {
    final q = placeWords(query);
    if (q.isEmpty || q.join().length < 2) return const [];
    final scored = <(_Entry, double)>[];
    for (final e in _entries) {
      var score = 0;
      var ok = true;
      for (final w in q) {
        var best = -1;
        for (final word in e.words) {
          if (word == w) {
            best = 2;
          } else if (best < 1 && word.startsWith(w)) {
            best = 1;
          }
        }
        if (best < 0) {
          ok = false;
          break;
        }
        score += best;
      }
      if (!ok) continue;
      // The whole name typed beats a longer name that starts with it.
      if (score == 2 * q.length && (q.length == e.arCount || q.length == e.enCount)) score += 3;
      final length = [
        e.arCount == 0 ? 99 : e.arCount,
        e.enCount == 0 ? 99 : e.enCount,
      ].reduce((a, b) => a < b ? a : b);
      scored.add((e, score * 10 - _rank[e.kind]! * 2 - length * 0.1));
    }
    scored.sort((a, b) => b.$2.compareTo(a.$2));
    return [for (final (e, _) in scored.take(limit)) _hit(e, language)];
  }

  PlaceHit _hit(_Entry e, String language) {
    String pick(List<dynamic> r) {
      final ar = r[1] as String;
      final en = r[2] as String;
      return language == 'ar' ? (ar.isNotEmpty ? ar : en) : (en.isNotEmpty ? en : ar);
    }

    final label = (e.row[5] as num).toInt();
    return PlaceHit(
      kind: e.kind,
      name: pick(e.row),
      area: label >= 0 && label < _rows.length ? pick(_rows[label]) : '',
      lat: (e.row[4] as num).toDouble(),
      lng: (e.row[3] as num).toDouble(),
      zoom: _zoom[e.kind]!,
    );
  }
}

/// The place list's address, beside the map's styles.
String get placesUrl {
  final base = mapBaseUrl.endsWith('/')
      ? mapBaseUrl.substring(0, mapBaseUrl.length - 1)
      : mapBaseUrl;
  return '$base/styles/places-jordan-v1.json';
}

/// Loaded once per app run (about 300 KB compressed). Tests replace it.
final placeIndexProvider = FutureProvider<PlaceIndex>((ref) async {
  final res = await Dio().get<Object>(placesUrl, options: Options(responseType: ResponseType.json));
  return PlaceIndex.fromJson(res.data);
});
