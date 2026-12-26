import 'package:dio/dio.dart';

DateTime _day(String iso) {
  final d = DateTime.parse(iso.length >= 10 ? iso.substring(0, 10) : iso);
  return DateTime(d.year, d.month, d.day);
}

/// One subject's line in a daily summary, e.g. "Mathematics: student book pages 91 and 92".
class ClassDayEntry {
  const ClassDayEntry({required this.subject, required this.text});

  final String subject;
  final String text;

  factory ClassDayEntry.fromJson(Map<String, dynamic> json) => ClassDayEntry(
    subject: json['subject'] as String? ?? '',
    text: json['text'] as String? ?? '',
  );
}

/// What a class studied on one school day, as the school office sent it.
class ClassDay {
  const ClassDay({
    required this.id,
    required this.date,
    required this.entries,
    this.noteToParents,
    this.sectionName,
    this.gradeNameEn,
    this.gradeNameAr,
  });

  final String id;

  /// The school day (local date, no time).
  final DateTime date;
  final List<ClassDayEntry> entries;
  final String? noteToParents;
  final String? sectionName;
  final String? gradeNameEn;
  final String? gradeNameAr;

  factory ClassDay.fromJson(Map<String, dynamic> json) {
    final section = json['section'] as Map<String, dynamic>?;
    final grade = section?['grade'] as Map<String, dynamic>?;
    return ClassDay(
      id: json['id'] as String,
      date: _day(json['date'] as String),
      entries: (json['entries'] as List<dynamic>? ?? const [])
          .map((e) => ClassDayEntry.fromJson(e as Map<String, dynamic>))
          .toList(),
      noteToParents: json['noteToParents'] as String?,
      sectionName: section?['name'] as String?,
      gradeNameEn: grade?['nameEn'] as String?,
      gradeNameAr: grade?['nameAr'] as String?,
    );
  }
}

/// One exam: the day, the subject and what to study.
class ExamEntry {
  const ExamEntry({
    required this.date,
    required this.subject,
    required this.material,
  });

  final DateTime date;
  final String subject;
  final String material;

  factory ExamEntry.fromJson(Map<String, dynamic> json) => ExamEntry(
    date: _day(json['date'] as String),
    subject: json['subject'] as String? ?? '',
    material: json['material'] as String? ?? '',
  );
}

/// A grade's published exam timetable.
class ExamSchedule {
  const ExamSchedule({
    required this.id,
    required this.title,
    required this.entries,
  });

  final String id;
  final String title;

  /// In date order.
  final List<ExamEntry> entries;

  factory ExamSchedule.fromJson(Map<String, dynamic> json) => ExamSchedule(
    id: json['id'] as String,
    title: json['title'] as String? ?? '',
    entries:
        (json['entries'] as List<dynamic>? ?? const [])
            .map((e) => ExamEntry.fromJson(e as Map<String, dynamic>))
            .toList()
          ..sort((a, b) => a.date.compareTo(b.date)),
  );
}

/// Daily summaries and exam schedules: the student's own (`/me`) or a parent's child (`/parent`).
class ClassNewsApi {
  ClassNewsApi(this._dio);

  final Dio _dio;

  Future<List<ClassDay>> classDays({String? studentId}) async {
    final res = await _dio.get<List<dynamic>>(
      studentId == null ? '/me/class-days' : '/parent/class-days',
      queryParameters: studentId == null ? null : {'studentId': studentId},
    );
    return (res.data ?? [])
        .map((e) => ClassDay.fromJson(e as Map<String, dynamic>))
        .toList();
  }

  Future<List<ExamSchedule>> exams({String? studentId}) async {
    final res = await _dio.get<List<dynamic>>(
      studentId == null ? '/me/exams' : '/parent/exams',
      queryParameters: studentId == null ? null : {'studentId': studentId},
    );
    return (res.data ?? [])
        .map((e) => ExamSchedule.fromJson(e as Map<String, dynamic>))
        .toList();
  }
}
