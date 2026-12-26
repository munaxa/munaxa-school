import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:intl/date_symbol_data_local.dart';
import 'package:munaxa_mobile/core/config/flavor.dart';
import 'package:munaxa_mobile/data/auth/token_storage.dart';
import 'package:munaxa_mobile/features/auth/auth_providers.dart';
import 'package:munaxa_mobile/features/settings/locale_controller.dart';
import 'package:munaxa_mobile/features/teacher/teacher_message_compose.dart';
import 'package:munaxa_mobile/features/teacher/teacher_shell.dart';

class _EmptyTokenStorage implements TokenStorage {
  @override
  Future<String?> readAccess() async => null;
  @override
  Future<String?> readRefresh() async => null;
  @override
  Future<void> save({required String access, required String refresh}) async {}
  @override
  Future<void> clear() async {}
}

class _EnglishLocaleController extends LocaleController {
  @override
  Locale build() => const Locale('en');
}

const _classA = {
  'sectionId': 'sec-a',
  'sectionName': 'A',
  'gradeId': 'g5',
  'gradeNameEn': 'Grade 5',
  'gradeNameAr': 'الخامس',
  'gradeLevel': 5,
  'studentCount': 2,
  'subjects': ['Mathematics', 'رياضيات'],
  'anySubject': false,
};

/// A fake School API: answers the teacher endpoints and records every request, so the tests can
/// check the app only ever calls `/teacher/*` (plus the teacher's own notifications).
class _FakeSchool extends Interceptor {
  final List<RequestOptions> requests = [];

  @override
  void onRequest(RequestOptions options, RequestInterceptorHandler handler) {
    requests.add(options);
    final path = options.path;
    Object? body;
    if (options.method == 'DELETE') {
      body = null;
    } else if (path == '/teacher/me') {
      body = {
        'firstNameEn': 'Ahmed',
        'lastNameEn': 'Omar',
        'firstNameAr': 'أحمد',
        'lastNameAr': 'عمر',
        'classCount': 1,
      };
    } else if (path == '/teacher/classes') {
      body = [_classA];
    } else if (path == '/teacher/timetable') {
      body = {
        'date': options.queryParameters['date'],
        'live': {'state': 'BEFORE_SCHOOL', 'current': null},
        'classes': [
          {
            'classNumber': 2,
            'startTime': '09:00',
            'endTime': '09:45',
            'subjectName': 'Mathematics',
            'status': 'SCHEDULED',
            'sectionId': 'sec-a',
            'sectionName': 'A',
            'gradeNameEn': 'Grade 5',
            'gradeNameAr': 'الخامس',
            'attendanceTaken': true,
          },
        ],
      };
    } else if (path == '/teacher/homework') {
      body = [
        {
          'id': 'hw1',
          'sectionId': 'sec-a',
          'subject': 'Mathematics',
          'title': 'Fractions, page 44',
          'dueDate': '2020-01-05T00:00:00.000Z',
          'mine': true,
          'markedCount': 1,
        },
      ];
    } else if (path == '/teacher/classes/sec-a/students') {
      body = [
        {
          'id': 'st1',
          'firstNameEn': 'Lina',
          'lastNameEn': 'Haddad',
          'firstNameAr': 'لينا',
          'lastNameAr': 'حداد',
        },
        {
          'id': 'st2',
          'firstNameEn': 'Omar',
          'lastNameEn': 'Khalil',
          'firstNameAr': 'عمر',
          'lastNameAr': 'خليل',
        },
      ];
    } else if (path == '/teacher/classes/sec-a/behavior') {
      body = [
        {
          'id': 'n1',
          'type': 'POSITIVE',
          'title': 'Helped a classmate',
          'points': 2,
          'date': '2026-12-24T00:00:00.000Z',
          'student': {
            'id': 'st1',
            'firstNameEn': 'Lina',
            'lastNameEn': 'Haddad',
            'firstNameAr': 'لينا',
            'lastNameAr': 'حداد',
          },
        },
      ];
    } else if (path == '/teacher/classes/sec-a/grades') {
      body = {
        'students': [
          {
            'id': 'st1',
            'firstNameEn': 'Lina',
            'lastNameEn': 'Haddad',
            'firstNameAr': 'لينا',
            'lastNameAr': 'حداد',
          },
        ],
        'records': [
          {
            'studentId': 'st1',
            'subject': 'Mathematics',
            'assessment': 'First month exam',
            'score': '18',
            'maxScore': '20',
            'examKind': 'FIRST_MONTH',
          },
        ],
        'exams': [
          {'kind': 'FIRST_MONTH', 'maxMark': 20},
          {'kind': 'FINAL', 'maxMark': 40},
        ],
        'semesters': [
          {'id': 'sem1', 'name': 'First semester', 'sequence': 1},
        ],
        'currentSemesterId': 'sem1',
      };
    } else if (path.startsWith('/attendance/students')) {
      body = <Object>[];
    } else if (path == '/teacher/messages/sent') {
      body = <Object>[];
    } else if (path == '/teacher/messages') {
      body = {'id': 'm1', 'recipients': 3};
    } else if (path.startsWith('/notifications')) {
      body = path.endsWith('unread-count') ? {'count': 0} : <Object>[];
    } else {
      body = <Object>[];
    }
    handler.resolve(Response(requestOptions: options, statusCode: 200, data: body));
  }
}

Widget _app(_FakeSchool fake, Widget home) {
  final dio = Dio(BaseOptions(baseUrl: 'http://school.test/api/v1'))..interceptors.add(fake);
  return ProviderScope(
    overrides: [
      tokenStorageProvider.overrideWithValue(_EmptyTokenStorage()),
      localeProvider.overrideWith(_EnglishLocaleController.new),
      dioProvider.overrideWithValue(dio),
    ],
    child: MaterialApp(home: home),
  );
}

void main() {
  setUpAll(() async {
    await initializeDateFormatting('en');
    await initializeDateFormatting('ar');
  });

  setUp(() {
    AppConfig.init(
      const AppConfig(
        flavor: Flavor.teacher,
        appName: 'Munaxa Teacher',
        apiBaseUrl: 'http://school.test/api/v1',
      ),
    );
  });

  testWidgets('opens on the teacher timetable and lists only their classes', (tester) async {
    final fake = _FakeSchool();
    await tester.pumpWidget(_app(fake, const TeacherShell()));
    await tester.pumpAndSettle();

    // A greeting with the teacher's first name, and the day's lesson with its saved attendance.
    expect(find.textContaining(', Ahmed'), findsOneWidget);
    expect(find.text('Mathematics'), findsWidgets);
    expect(find.text('09:45'), findsWidgets);
    expect(find.text('Taken'), findsOneWidget);

    await tester.tap(find.text('Classes').last);
    await tester.pumpAndSettle();
    expect(find.text('Grade 5 · A'), findsOneWidget);
    expect(find.text('2 students'), findsOneWidget);

    // The app never calls the school-wide lists or any admin endpoint.
    final paths = fake.requests.map((r) => r.path).toSet();
    expect(
      paths.every((p) => p.startsWith('/teacher/') || p.startsWith('/notifications')),
      isTrue,
      reason: 'unexpected calls: $paths',
    );
  });

  testWidgets('the Homework tab shows how many hand-ins are marked', (tester) async {
    final fake = _FakeSchool();
    await tester.pumpWidget(_app(fake, const TeacherShell()));
    await tester.pumpAndSettle();

    await tester.tap(find.text('Homework').last);
    await tester.pumpAndSettle();
    expect(find.text('To check'), findsOneWidget);
    expect(find.text('Fractions, page 44'), findsOneWidget);
    expect(find.text('1 of 2 marked'), findsOneWidget);
  });

  testWidgets('class page: exams from the school, and a note deleted only after asking', (
    tester,
  ) async {
    final fake = _FakeSchool();
    await tester.pumpWidget(_app(fake, const TeacherShell()));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Classes').last);
    await tester.pumpAndSettle();
    await tester.tap(find.text('Grade 5 · A'));
    await tester.pumpAndSettle();

    // Marks follow the exams the school switched on for the grade, out of its maximum.
    await tester.tap(find.text('Marks'));
    await tester.pumpAndSettle();
    expect(find.text('First month exam'), findsOneWidget);
    expect(find.text('out of 20'), findsOneWidget);
    expect(find.text('Final exam'), findsOneWidget);
    expect(find.text('All entered'), findsOneWidget);

    await tester.tap(find.text('Behaviour'));
    await tester.pumpAndSettle();
    expect(find.text("Only the student's parents read it"), findsOneWidget);
    expect(find.text('Lina Haddad'), findsOneWidget);

    await tester.tap(find.byTooltip('More').last);
    await tester.pumpAndSettle();
    await tester.tap(find.text('Delete').last);
    await tester.pumpAndSettle();
    expect(find.textContaining('Delete this note?'), findsOneWidget);
    await tester.tap(find.text('Cancel'));
    await tester.pumpAndSettle();
    expect(fake.requests.where((r) => r.method == 'DELETE'), isEmpty);

    await tester.tap(find.byTooltip('More').last);
    await tester.pumpAndSettle();
    await tester.tap(find.text('Delete').last);
    await tester.pumpAndSettle();
    await tester.tap(find.text('Delete').last);
    await tester.pumpAndSettle();
    expect(fake.requests.where((r) => r.method == 'DELETE').single.path, '/behavior/n1');
  });

  testWidgets('sends a class message to the chosen class', (tester) async {
    final fake = _FakeSchool();
    await tester.pumpWidget(_app(fake, const TeacherMessageCompose()));
    await tester.pumpAndSettle();

    await tester.tap(find.byType(DropdownButtonFormField<String>));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Grade 5 · A').last);
    await tester.pumpAndSettle();
    await tester.enterText(find.widgetWithText(TextField, 'Subject line'), 'Trip');
    await tester.enterText(find.widgetWithText(TextField, 'Message'), 'Science trip on Thursday.');
    await tester.tap(find.text('Send'));
    await tester.pumpAndSettle();

    final post = fake.requests.firstWhere((r) => r.path == '/teacher/messages');
    expect(post.method, 'POST');
    expect(post.data, {'sectionId': 'sec-a', 'title': 'Trip', 'body': 'Science trip on Thursday.'});
  });
}
