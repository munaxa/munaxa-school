import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/config/flavor.dart';
import '../../data/academics/child_record_api.dart';
import '../../data/student/student_api.dart';
import '../auth/auth_providers.dart';
import '../parent_portal/parent_portal_providers.dart';

final childRecordApiProvider = Provider<ChildRecordApi>(
  (ref) => ChildRecordApi(ref.watch(dioProvider)),
);

/// The signed-in student's badges, or the parent's selected child's.
final badgesProvider = FutureProvider<List<EarnedAchievement>>((ref) async {
  if (AppConfig.instance.flavor != Flavor.parent) {
    return ref.watch(childRecordApiProvider).badges();
  }
  final child = ref.watch(selectedChildIdProvider);
  if (child == null) return const [];
  return ref.watch(childRecordApiProvider).badges(studentId: child);
});

/// The parent's selected child's attendance, by day, newest first.
final childAttendanceProvider = FutureProvider<List<AttendanceDay>>((
  ref,
) async {
  final child = ref.watch(selectedChildIdProvider);
  if (child == null) return const [];
  return ref.watch(childRecordApiProvider).attendance(child);
});

/// The parent's selected child's behaviour notes, newest first.
final childBehaviorProvider = FutureProvider<List<BehaviorNote>>((ref) async {
  final child = ref.watch(selectedChildIdProvider);
  if (child == null) return const [];
  return ref.watch(childRecordApiProvider).behavior(child);
});
