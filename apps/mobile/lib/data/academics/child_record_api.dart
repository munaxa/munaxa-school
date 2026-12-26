import 'package:dio/dio.dart';

import '../student/student_api.dart';

/// One school day of a child's attendance: the day's status and each class's mark.
class AttendanceDay {
  const AttendanceDay({
    required this.date,
    required this.status,
    required this.classes,
  });

  final DateTime date;

  /// PRESENT, LATE, EXCUSED or ABSENT for the day as a whole.
  final String status;

  /// Class number to status, for the classes that were marked (0 is the whole day).
  final Map<int, String> classes;

  bool get isAbsent => status == 'ABSENT';
  bool get isLate => status == 'LATE';
  bool get isExcused => status == 'EXCUSED';
}

/// A note a teacher wrote about a child.
class BehaviorNote {
  const BehaviorNote({
    required this.id,
    required this.type,
    required this.title,
    required this.date,
    this.description,
    this.writtenByEn,
    this.writtenByAr,
  });

  final String id;

  /// POSITIVE, NEGATIVE or NEUTRAL.
  final String type;
  final String title;
  final String? description;
  final DateTime date;
  final String? writtenByEn;
  final String? writtenByAr;

  factory BehaviorNote.fromJson(Map<String, dynamic> json) {
    final w = json['writtenBy'] as Map<String, dynamic>?;
    String? name(String first, String last) {
      final n = '${w?[first] ?? ''} ${w?[last] ?? ''}'.trim();
      return n.isEmpty ? null : n;
    }

    return BehaviorNote(
      id: json['id'] as String,
      type: json['type'] as String? ?? 'NEUTRAL',
      title: json['title'] as String? ?? '',
      description: json['description'] as String?,
      date: DateTime.parse(json['date'] as String),
      writtenByEn: name('firstNameEn', 'lastNameEn'),
      writtenByAr:
          name('firstNameAr', 'lastNameAr') ??
          name('firstNameEn', 'lastNameEn'),
    );
  }
}

const _rank = {'PRESENT': 0, 'EXCUSED': 1, 'LATE': 2, 'ABSENT': 3};

/// Groups attendance marks into days, newest first. The whole-day mark wins when there is one;
/// otherwise the day takes its worst class mark.
List<AttendanceDay> attendanceDays(List<dynamic> rows) {
  final byDate = <String, Map<int, String>>{};
  for (final r in rows) {
    final row = r as Map<String, dynamic>;
    final date = (row['date'] as String).substring(0, 10);
    (byDate[date] ??= {})[(row['classNumber'] as num?)?.toInt() ?? 0] =
        row['status'] as String? ?? 'PRESENT';
  }
  final days = <AttendanceDay>[];
  for (final e in byDate.entries) {
    final marks = e.value;
    final status =
        marks[0] ??
        marks.values.reduce(
          (a, b) => (_rank[a] ?? 0) >= (_rank[b] ?? 0) ? a : b,
        );
    days.add(
      AttendanceDay(
        date: DateTime.parse(e.key),
        status: status,
        classes: marks,
      ),
    );
  }
  days.sort((a, b) => b.date.compareTo(a.date));
  return days;
}

/// A child's record at school: badges for the student and their parents; attendance and
/// behaviour notes for parents only (owner, 26 Dec 2026).
class ChildRecordApi {
  ChildRecordApi(this._dio);

  final Dio _dio;

  /// The signed-in student's badges (no studentId), or a parent's child's.
  Future<List<EarnedAchievement>> badges({String? studentId}) async {
    final res = await _dio.get<List<dynamic>>(
      studentId == null ? '/me/achievements' : '/parent/achievements',
      queryParameters: studentId == null ? null : {'studentId': studentId},
    );
    return (res.data ?? [])
        .map((e) => EarnedAchievement.fromJson(e as Map<String, dynamic>))
        .toList();
  }

  Future<List<AttendanceDay>> attendance(String studentId) async {
    final res = await _dio.get<List<dynamic>>(
      '/parent/attendance',
      queryParameters: {'studentId': studentId},
    );
    return attendanceDays(res.data ?? const []);
  }

  Future<List<BehaviorNote>> behavior(String studentId) async {
    final res = await _dio.get<List<dynamic>>(
      '/parent/behavior',
      queryParameters: {'studentId': studentId},
    );
    return (res.data ?? [])
        .map((e) => BehaviorNote.fromJson(e as Map<String, dynamic>))
        .toList();
  }
}
