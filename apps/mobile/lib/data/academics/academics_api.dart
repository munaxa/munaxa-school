import 'package:dio/dio.dart';

class HomeworkItem {
  const HomeworkItem({
    required this.id,
    required this.subject,
    required this.title,
    required this.dueDate,
  });

  final String id;
  final String subject;
  final String title;
  final String dueDate;

  factory HomeworkItem.fromJson(Map<String, dynamic> json) => HomeworkItem(
        id: json['id'] as String,
        subject: json['subject'] as String,
        title: json['title'] as String,
        dueDate: json['dueDate'] as String,
      );
}

/// One mark in the grade report: one of the school's exams (examKind) or a mark the
/// teacher named, out of its own maximum, with its semester.
class ReportMark {
  const ReportMark({
    required this.assessment,
    required this.score,
    required this.maxScore,
    this.examKind,
    this.semesterId,
    this.semesterName,
    this.semesterSequence,
  });
  final String assessment;
  final String? examKind;
  final String? semesterId;
  final String? semesterName;
  final int? semesterSequence;
  final double score;
  final double maxScore;

  factory ReportMark.fromJson(Map<String, dynamic> json) => ReportMark(
        assessment: json['assessment'] as String? ?? '',
        examKind: json['examKind'] as String?,
        semesterId: json['semesterId'] as String?,
        semesterName: json['semesterName'] as String?,
        semesterSequence: (json['semesterSequence'] as num?)?.toInt(),
        score: (json['score'] as num?)?.toDouble() ?? 0,
        maxScore: (json['maxScore'] as num?)?.toDouble() ?? 0,
      );
}

class SubjectReport {
  const SubjectReport({
    required this.subject,
    required this.averagePercent,
    required this.count,
    this.totalScore,
    this.totalMax,
    this.marks = const [],
  });
  final String subject;
  final double averagePercent;
  final int count;

  /// Set when every mark of the subject is one of the school's exams (they add up).
  final double? totalScore;
  final double? totalMax;

  /// In semester order: first month, second month, participation, final, then named marks.
  final List<ReportMark> marks;

  factory SubjectReport.fromJson(Map<String, dynamic> json) => SubjectReport(
        subject: json['subject'] as String,
        averagePercent: (json['averagePercent'] as num).toDouble(),
        count: (json['count'] as num).toInt(),
        totalScore: (json['totalScore'] as num?)?.toDouble(),
        totalMax: (json['totalMax'] as num?)?.toDouble(),
        marks: ((json['marks'] as List<dynamic>?) ?? [])
            .cast<Map<String, dynamic>>()
            .map(ReportMark.fromJson)
            .toList(),
      );
}

class GradeReport {
  const GradeReport({required this.overallPercent, required this.subjects});
  final double overallPercent;
  final List<SubjectReport> subjects;

  /// The semesters the marks belong to, in the school's order (id -> name).
  List<({String id, String name})> get semesters {
    final seen = <String, ({String name, int seq})>{};
    for (final sub in subjects) {
      for (final m in sub.marks) {
        final id = m.semesterId;
        final name = m.semesterName;
        if (id != null && name != null) {
          seen[id] = (name: name, seq: m.semesterSequence ?? 0);
        }
      }
    }
    final list = seen.entries.toList()
      ..sort((a, b) => a.value.seq.compareTo(b.value.seq));
    return [for (final e in list) (id: e.key, name: e.value.name)];
  }

  factory GradeReport.fromJson(Map<String, dynamic> json) => GradeReport(
        overallPercent: (json['overallPercent'] as num).toDouble(),
        subjects: ((json['subjects'] as List<dynamic>?) ?? [])
            .cast<Map<String, dynamic>>()
            .map(SubjectReport.fromJson)
            .toList(),
      );
}

/// Academic reads for the Student/Parent apps (homework list + grade report).
class AcademicsApi {
  AcademicsApi(this._dio);

  final Dio _dio;

  Future<List<HomeworkItem>> homework(String sectionId) async {
    final res = await _dio.get<List<dynamic>>(
      '/homework',
      queryParameters: {'sectionId': sectionId},
    );
    return (res.data ?? []).cast<Map<String, dynamic>>().map(HomeworkItem.fromJson).toList();
  }

  Future<GradeReport> gradeReport(String studentId, {String? semesterId}) async {
    final res = await _dio.get<Map<String, dynamic>>(
      '/grade-records/students/$studentId/report',
      queryParameters: {if (semesterId != null) 'semesterId': semesterId},
    );
    return GradeReport.fromJson(res.data!);
  }
}
