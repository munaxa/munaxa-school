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
    if (path == '/teacher/me') {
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
          },
        ],
      };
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

    expect(find.text('Hello, Ahmed Omar'), findsOneWidget);
    expect(find.text('Mathematics'), findsOneWidget);
    expect(find.textContaining('09:00–09:45'), findsOneWidget);

    await tester.tap(find.text('My classes').last);
    await tester.pumpAndSettle();
    expect(find.text('Grade 5 · A'), findsOneWidget);
    expect(find.textContaining('2 students'), findsOneWidget);

    // The app never calls the school-wide lists or any admin endpoint.
    final paths = fake.requests.map((r) => r.path).toSet();
    expect(
      paths.every((p) => p.startsWith('/teacher/') || p.startsWith('/notifications')),
      isTrue,
      reason: 'unexpected calls: $paths',
    );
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
