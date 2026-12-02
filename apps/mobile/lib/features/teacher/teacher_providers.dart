import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../data/teacher/teacher_api.dart';
import '../auth/auth_providers.dart';

/// The teacher app API client (shares the authenticated Dio instance).
final teacherApiProvider = Provider<TeacherApi>((ref) => TeacherApi(ref.watch(dioProvider)));

/// The signed-in teacher's profile.
final teacherProfileProvider = FutureProvider<TeacherProfile>((ref) async {
  return ref.watch(teacherApiProvider).me();
});

/// The classes this teacher teaches (never the whole school's sections).
final myClassesProvider = FutureProvider<List<TeacherClass>>((ref) async {
  return ref.watch(teacherApiProvider).classes();
});

/// The roster of one of the teacher's classes.
final classRosterProvider = FutureProvider.family<List<RosterStudent>, String>((
  ref,
  sectionId,
) async {
  return ref.watch(teacherApiProvider).roster(sectionId);
});

/// The teacher's lessons on one day. The key is a `YYYY-MM-DD` date.
final teacherDayProvider = FutureProvider.family<TeacherDay, String>((ref, isoDate) async {
  return ref.watch(teacherApiProvider).day(DateTime.parse(isoDate));
});

/// Homework in one of the teacher's classes.
final classHomeworkProvider = FutureProvider.family<List<TeacherHomework>, String>((
  ref,
  sectionId,
) async {
  return ref.watch(teacherApiProvider).homework(sectionId: sectionId);
});

/// Grades in one of the teacher's classes (their subjects only).
final classGradesProvider = FutureProvider.family<ClassGrades, String>((ref, sectionId) async {
  return ref.watch(teacherApiProvider).grades(sectionId);
});

/// Messages this teacher sent to their classes.
final sentMessagesProvider = FutureProvider<List<SentMessage>>((ref) async {
  return ref.watch(teacherApiProvider).sentMessages();
});

/// Subjects to offer for a class: the distinct names the teacher teaches there, preferring the
/// form in the current language when both forms are present. Empty for a class teacher.
List<String> subjectChoices(TeacherClass c, String lang) {
  final arabic = RegExp(r'[؀-ۿ]');
  final inLang = c.subjects.where((s) => arabic.hasMatch(s) == (lang == 'ar')).toList();
  return inLang.isNotEmpty ? inLang : c.subjects;
}

final homeworkHandInsProvider = FutureProvider.autoDispose.family<HandIns, String>((
  ref,
  homeworkId,
) async {
  return ref.watch(teacherApiProvider).handIns(homeworkId);
});
