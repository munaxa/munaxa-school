import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/config/flavor.dart';
import '../../data/academics/class_news_api.dart';
import '../auth/auth_providers.dart';
import '../parent_portal/parent_portal_providers.dart';

final classNewsApiProvider = Provider<ClassNewsApi>(
  (ref) => ClassNewsApi(ref.watch(dioProvider)),
);

/// Whose class to read: null for the signed-in student, or the parent's selected child.
/// `false` while a parent has no child picked yet.
final _classNewsTargetProvider = Provider<({bool ready, String? studentId})>((
  ref,
) {
  if (AppConfig.instance.flavor != Flavor.parent) {
    return (ready: true, studentId: null);
  }
  final child = ref.watch(selectedChildIdProvider);
  return (ready: child != null, studentId: child);
});

/// The class's sent daily summaries, newest first.
final classDaysProvider = FutureProvider<List<ClassDay>>((ref) async {
  final target = ref.watch(_classNewsTargetProvider);
  if (!target.ready) return const [];
  return ref.watch(classNewsApiProvider).classDays(studentId: target.studentId);
});

/// The grade's published exam schedules that still have an exam to come.
final examSchedulesProvider = FutureProvider<List<ExamSchedule>>((ref) async {
  final target = ref.watch(_classNewsTargetProvider);
  if (!target.ready) return const [];
  return ref.watch(classNewsApiProvider).exams(studentId: target.studentId);
});
