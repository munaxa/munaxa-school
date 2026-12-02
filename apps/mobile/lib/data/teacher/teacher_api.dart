import 'package:dio/dio.dart';

/// The signed-in teacher (from `GET /teacher/me`).
class TeacherProfile {
  const TeacherProfile({
    required this.firstNameEn,
    required this.lastNameEn,
    required this.firstNameAr,
    required this.lastNameAr,
    required this.classCount,
    this.specialization,
  });

  final String firstNameEn;
  final String lastNameEn;
  final String firstNameAr;
  final String lastNameAr;
  final int classCount;
  final String? specialization;

  String name(String lang) =>
      lang == 'ar' ? '$firstNameAr $lastNameAr' : '$firstNameEn $lastNameEn';

  factory TeacherProfile.fromJson(Map<String, dynamic> json) => TeacherProfile(
    firstNameEn: json['firstNameEn'] as String? ?? '',
    lastNameEn: json['lastNameEn'] as String? ?? '',
    firstNameAr: json['firstNameAr'] as String? ?? '',
    lastNameAr: json['lastNameAr'] as String? ?? '',
    classCount: (json['classCount'] as num?)?.toInt() ?? 0,
    specialization: json['specialization'] as String?,
  );
}

/// One class (section) the teacher teaches, with the subjects they teach in it.
class TeacherClass {
  const TeacherClass({
    required this.sectionId,
    required this.sectionName,
    required this.gradeNameEn,
    required this.gradeNameAr,
    required this.studentCount,
    required this.subjects,
    required this.anySubject,
  });

  final String sectionId;
  final String sectionName;
  final String gradeNameEn;
  final String gradeNameAr;
  final int studentCount;

  /// Subject names (English and Arabic forms may both be present).
  final List<String> subjects;

  /// True for a class teacher: any subject may be used in this class.
  final bool anySubject;

  String label(String lang) => '${lang == 'ar' ? gradeNameAr : gradeNameEn} · $sectionName';

  factory TeacherClass.fromJson(Map<String, dynamic> json) => TeacherClass(
    sectionId: json['sectionId'] as String,
    sectionName: json['sectionName'] as String? ?? '',
    gradeNameEn: json['gradeNameEn'] as String? ?? '',
    gradeNameAr: json['gradeNameAr'] as String? ?? '',
    studentCount: (json['studentCount'] as num?)?.toInt() ?? 0,
    subjects: ((json['subjects'] as List<dynamic>?) ?? []).cast<String>(),
    anySubject: json['anySubject'] as bool? ?? false,
  );
}

/// A student on a class roster.
class RosterStudent {
  const RosterStudent({
    required this.id,
    required this.firstNameEn,
    required this.lastNameEn,
    required this.firstNameAr,
    required this.lastNameAr,
  });

  final String id;
  final String firstNameEn;
  final String lastNameEn;
  final String firstNameAr;
  final String lastNameAr;

  String get fullNameEn => '$firstNameEn $lastNameEn';
  String get fullNameAr => '$firstNameAr $lastNameAr';
  String name(String lang) => lang == 'ar' ? fullNameAr : fullNameEn;

  factory RosterStudent.fromJson(Map<String, dynamic> json) => RosterStudent(
    id: json['id'] as String,
    firstNameEn: json['firstNameEn'] as String? ?? '',
    lastNameEn: json['lastNameEn'] as String? ?? '',
    firstNameAr: json['firstNameAr'] as String? ?? '',
    lastNameAr: json['lastNameAr'] as String? ?? '',
  );
}

/// One lesson on the teacher's day.
class TeacherLesson {
  const TeacherLesson({
    required this.classNumber,
    required this.startTime,
    required this.endTime,
    required this.subject,
    required this.status,
    required this.sectionId,
    required this.sectionName,
    required this.gradeNameEn,
    required this.gradeNameAr,
    this.locationName,
    this.note,
  });

  final int classNumber;
  final String startTime;
  final String endTime;
  final String subject;
  final String status; // SCHEDULED | CANCELLED | SUBSTITUTED | REPLACED
  final String sectionId;
  final String sectionName;
  final String gradeNameEn;
  final String gradeNameAr;
  final String? locationName;
  final String? note;

  bool get cancelled => status == 'CANCELLED';
  String classLabel(String lang) => '${lang == 'ar' ? gradeNameAr : gradeNameEn} · $sectionName';

  factory TeacherLesson.fromJson(Map<String, dynamic> json) => TeacherLesson(
    classNumber: (json['classNumber'] as num?)?.toInt() ?? 0,
    startTime: json['startTime'] as String? ?? '',
    endTime: json['endTime'] as String? ?? '',
    subject: (json['subjectName'] ?? json['subject'] ?? '') as String,
    status: json['status'] as String? ?? 'SCHEDULED',
    sectionId: json['sectionId'] as String? ?? '',
    sectionName: json['sectionName'] as String? ?? '',
    gradeNameEn: json['gradeNameEn'] as String? ?? '',
    gradeNameAr: json['gradeNameAr'] as String? ?? '',
    locationName: json['locationName'] as String?,
    note: json['note'] as String?,
  );
}

/// The teacher's resolved day (`date` is the school's local calendar date).
class TeacherDay {
  const TeacherDay({required this.date, required this.lessons, this.liveState, this.current});

  final String date;
  final List<TeacherLesson> lessons;
  final String? liveState;
  final TeacherLesson? current;

  factory TeacherDay.fromJson(Map<String, dynamic> json) {
    final live = json['live'] as Map<String, dynamic>?;
    final current = live?['current'] as Map<String, dynamic>?;
    return TeacherDay(
      date: json['date'] as String? ?? '',
      lessons: ((json['classes'] as List<dynamic>?) ?? [])
          .cast<Map<String, dynamic>>()
          .map(TeacherLesson.fromJson)
          .toList(),
      liveState: live?['state'] as String?,
      current: current == null ? null : TeacherLesson.fromJson(current),
    );
  }
}

class TeacherHomework {
  const TeacherHomework({
    required this.id,
    required this.sectionId,
    required this.subject,
    required this.title,
    required this.dueDate,
    required this.mine,
    this.description,
  });

  final String id;
  final String sectionId;
  final String subject;
  final String title;
  final String dueDate;
  final bool mine;
  final String? description;

  factory TeacherHomework.fromJson(Map<String, dynamic> json) => TeacherHomework(
    id: json['id'] as String,
    sectionId: json['sectionId'] as String,
    subject: json['subject'] as String? ?? '',
    title: json['title'] as String? ?? '',
    dueDate: json['dueDate'] as String? ?? '',
    mine: json['mine'] as bool? ?? false,
    description: json['description'] as String?,
  );
}

/// One student on a homework's hand-in list. [handIn] is null until the teacher marks them.
class HandInRow {
  const HandInRow({required this.student, required this.handIn, required this.parentNotified});

  final RosterStudent student;
  final String? handIn;
  final bool parentNotified;

  factory HandInRow.fromJson(Map<String, dynamic> json) => HandInRow(
    student: RosterStudent.fromJson(json),
    handIn: json['handIn'] as String?,
    parentNotified: json['parentNotified'] as bool? ?? false,
  );
}

class HandIns {
  const HandIns({required this.canMarkMissing, required this.students});

  /// False while the homework is not yet due: nobody can be marked missing before then.
  final bool canMarkMissing;
  final List<HandInRow> students;

  factory HandIns.fromJson(Map<String, dynamic> json) => HandIns(
    canMarkMissing: json['canMarkMissing'] as bool? ?? false,
    students: (json['students'] as List<dynamic>? ?? [])
        .cast<Map<String, dynamic>>()
        .map(HandInRow.fromJson)
        .toList(),
  );
}

class GradeItem {
  const GradeItem({
    required this.studentId,
    required this.subject,
    required this.assessment,
    required this.score,
    required this.maxScore,
  });

  final String studentId;
  final String subject;
  final String assessment;
  final double score;
  final double maxScore;

  factory GradeItem.fromJson(Map<String, dynamic> json) => GradeItem(
    studentId: json['studentId'] as String,
    subject: json['subject'] as String? ?? '',
    assessment: json['assessment'] as String? ?? '',
    // Prisma Decimal values arrive as strings.
    score: double.tryParse('${json['score']}') ?? 0,
    maxScore: double.tryParse('${json['maxScore']}') ?? 0,
  );
}

class ClassGrades {
  const ClassGrades({required this.students, required this.records});
  final List<RosterStudent> students;
  final List<GradeItem> records;

  /// Distinct (subject, assessment) pairs, newest-entered last as returned.
  List<({String subject, String assessment})> get assessments {
    final seen = <String>{};
    final out = <({String subject, String assessment})>[];
    for (final r in records) {
      if (seen.add('${r.subject}\u0000${r.assessment}')) {
        out.add((subject: r.subject, assessment: r.assessment));
      }
    }
    return out;
  }

  factory ClassGrades.fromJson(Map<String, dynamic> json) => ClassGrades(
    students: ((json['students'] as List<dynamic>?) ?? [])
        .cast<Map<String, dynamic>>()
        .map(RosterStudent.fromJson)
        .toList(),
    records: ((json['records'] as List<dynamic>?) ?? [])
        .cast<Map<String, dynamic>>()
        .map(GradeItem.fromJson)
        .toList(),
  );
}

class SentMessage {
  const SentMessage({
    required this.id,
    required this.title,
    required this.body,
    required this.createdAt,
    this.sectionId,
  });

  final String id;
  final String title;
  final String body;
  final String createdAt;
  final String? sectionId;

  factory SentMessage.fromJson(Map<String, dynamic> json) => SentMessage(
    id: json['id'] as String,
    title: json['title'] as String? ?? '',
    body: json['body'] as String? ?? '',
    createdAt: json['createdAt'] as String? ?? '',
    sectionId: json['sectionId'] as String?,
  );
}

/// The teacher app API (`/teacher/*`). The server limits every call to the signed-in teacher's
/// own classes; this client never calls the school-wide lists.
class TeacherApi {
  TeacherApi(this._dio);

  final Dio _dio;

  static String isoDate(DateTime d) =>
      '${d.year.toString().padLeft(4, '0')}-${d.month.toString().padLeft(2, '0')}-${d.day.toString().padLeft(2, '0')}';

  Future<TeacherProfile> me() async {
    final res = await _dio.get<Map<String, dynamic>>('/teacher/me');
    return TeacherProfile.fromJson(res.data!);
  }

  Future<List<TeacherClass>> classes() async {
    final res = await _dio.get<List<dynamic>>('/teacher/classes');
    return (res.data ?? []).cast<Map<String, dynamic>>().map(TeacherClass.fromJson).toList();
  }

  Future<List<RosterStudent>> roster(String sectionId) async {
    final res = await _dio.get<List<dynamic>>('/teacher/classes/$sectionId/students');
    return (res.data ?? []).cast<Map<String, dynamic>>().map(RosterStudent.fromJson).toList();
  }

  Future<TeacherDay> day(DateTime date) async {
    final res = await _dio.get<Map<String, dynamic>>(
      '/teacher/timetable',
      queryParameters: {'date': isoDate(date)},
    );
    return TeacherDay.fromJson(res.data!);
  }

  Future<List<TeacherHomework>> homework({String? sectionId}) async {
    final res = await _dio.get<List<dynamic>>(
      '/teacher/homework',
      queryParameters: {if (sectionId != null) 'sectionId': sectionId},
    );
    return (res.data ?? []).cast<Map<String, dynamic>>().map(TeacherHomework.fromJson).toList();
  }

  Future<void> createHomework({
    required String sectionId,
    required String subject,
    required String title,
    String? description,
    required DateTime dueDate,
  }) async {
    await _dio.post<Map<String, dynamic>>(
      '/teacher/homework',
      data: {
        'sectionId': sectionId,
        'subject': subject,
        'title': title,
        if (description != null && description.isNotEmpty) 'description': description,
        'dueDate': isoDate(dueDate),
      },
    );
  }

  Future<void> deleteHomework(String id) async {
    await _dio.delete<void>('/teacher/homework/$id');
  }

  Future<HandIns> handIns(String homeworkId) async {
    final res = await _dio.get<Map<String, dynamic>>('/teacher/homework/$homeworkId/hand-ins');
    return HandIns.fromJson(res.data!);
  }

  /// Saves the marks. Returns how many parents were told (students newly marked missing).
  Future<int> saveHandIns(String homeworkId, Map<String, String> statusByStudentId) async {
    final res = await _dio.put<Map<String, dynamic>>(
      '/teacher/homework/$homeworkId/hand-ins',
      data: {
        'entries': [
          for (final e in statusByStudentId.entries) {'studentId': e.key, 'status': e.value},
        ],
      },
    );
    return (res.data?['parentsNotified'] as num?)?.toInt() ?? 0;
  }

  Future<ClassGrades> grades(String sectionId, {String? subject}) async {
    final res = await _dio.get<Map<String, dynamic>>(
      '/teacher/classes/$sectionId/grades',
      queryParameters: {if (subject != null) 'subject': subject},
    );
    return ClassGrades.fromJson(res.data!);
  }

  Future<int> saveGrades({
    required String sectionId,
    required String subject,
    required String assessment,
    required double maxScore,
    required Map<String, double> scores,
  }) async {
    final res = await _dio.put<Map<String, dynamic>>(
      '/teacher/classes/$sectionId/grades',
      data: {
        'subject': subject,
        'assessment': assessment,
        'maxScore': maxScore,
        'entries': [
          for (final e in scores.entries) {'studentId': e.key, 'score': e.value},
        ],
      },
    );
    return (res.data?['saved'] as num?)?.toInt() ?? 0;
  }

  Future<List<SentMessage>> sentMessages() async {
    final res = await _dio.get<List<dynamic>>('/teacher/messages/sent');
    return (res.data ?? []).cast<Map<String, dynamic>>().map(SentMessage.fromJson).toList();
  }

  /// Message one class; its students and their parents receive it. Returns the recipient count.
  Future<int> sendMessage({
    required String sectionId,
    required String title,
    required String body,
  }) async {
    final res = await _dio.post<Map<String, dynamic>>(
      '/teacher/messages',
      data: {'sectionId': sectionId, 'title': title, 'body': body},
    );
    return (res.data?['recipients'] as num?)?.toInt() ?? 0;
  }
}
