import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:intl/date_symbol_data_local.dart';
import 'package:munaxa_mobile/core/config/flavor.dart';
import 'package:munaxa_mobile/data/auth/token_storage.dart';
import 'package:munaxa_mobile/features/auth/auth_providers.dart';
import 'package:munaxa_mobile/features/communication/messages_screen.dart';
import 'package:munaxa_mobile/features/settings/locale_controller.dart';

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

class _Locale extends LocaleController {
  _Locale(this.code);
  final String code;
  @override
  Locale build() => Locale(code);
}

/// A fake School API with one unread announcement (in both languages) and one read notice.
class _FakeSchool extends Interceptor {
  final List<RequestOptions> requests = [];
  bool read = false;

  @override
  void onRequest(RequestOptions options, RequestInterceptorHandler handler) {
    requests.add(options);
    final path = options.path;
    Object? body;
    if (path == '/notifications/me/unread-count') {
      body = {'count': read ? 0 : 1};
    } else if (path == '/notifications/me') {
      body = [
        {
          'id': 'n1',
          'title': 'School trip',
          'body': 'The trip to the museum is on Thursday. Bring water.',
          'titleEn': 'School trip',
          'bodyEn': 'The trip to the museum is on Thursday. Bring water.',
          'titleAr': 'رحلة مدرسية',
          'bodyAr': 'الرحلة إلى المتحف يوم الخميس. أحضروا الماء.',
          'category': 'ANNOUNCEMENT',
          'announcementId': 'a1',
          'readAt': read ? '2026-12-26T10:00:00.000Z' : null,
          'createdAt': '2026-12-26T08:00:00.000Z',
        },
        {
          'id': 'n2',
          'title': 'Lina was absent',
          'body': 'Lina was marked absent today.',
          'category': 'ATTENDANCE',
          'readAt': '2026-12-20T10:00:00.000Z',
          'createdAt': '2026-12-20T08:00:00.000Z',
        },
      ];
    } else if (path == '/notifications/n1/read') {
      read = true;
      body = {'updated': 1};
    } else {
      body = <Object>[];
    }
    handler.resolve(Response(requestOptions: options, statusCode: 200, data: body));
  }
}

Widget _app(_FakeSchool fake, String lang, Widget home) {
  final dio = Dio(BaseOptions(baseUrl: 'http://school.test/api/v1'))..interceptors.add(fake);
  return ProviderScope(
    overrides: [
      tokenStorageProvider.overrideWithValue(_EmptyTokenStorage()),
      localeProvider.overrideWith(() => _Locale(lang)),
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
        flavor: Flavor.parent,
        appName: 'Munaxa Parent',
        apiBaseUrl: 'http://school.test/api/v1',
      ),
    );
  });

  testWidgets('the bell shows the unread number and opens the messages', (tester) async {
    final fake = _FakeSchool();
    await tester.pumpWidget(
      _app(fake, 'en', Scaffold(appBar: AppBar(actions: const [MessagesBellButton()]))),
    );
    await tester.pumpAndSettle();
    expect(find.text('1'), findsOneWidget);

    await tester.tap(find.byType(MessagesBellButton));
    await tester.pumpAndSettle();
    expect(find.text('Messages'), findsOneWidget);
    expect(find.text('School trip'), findsOneWidget);
    expect(find.text('Lina was absent'), findsOneWidget);
  });

  testWidgets('opening a message marks it read and shows all of it', (tester) async {
    final fake = _FakeSchool();
    await tester.pumpWidget(_app(fake, 'en', const MessagesScreen()));
    await tester.pumpAndSettle();

    await tester.tap(find.text('School trip'));
    await tester.pumpAndSettle();
    expect(find.text('Announcement'), findsOneWidget);
    expect(find.text('The trip to the museum is on Thursday. Bring water.'), findsOneWidget);
    expect(
      fake.requests.any((r) => r.path == '/notifications/n1/read' && r.method == 'POST'),
      isTrue,
    );
  });

  testWidgets('in Arabic the reader sees the Arabic text the school wrote', (tester) async {
    final fake = _FakeSchool();
    await tester.pumpWidget(_app(fake, 'ar', const MessagesScreen()));
    await tester.pumpAndSettle();
    expect(find.text('الرسائل'), findsOneWidget);
    expect(find.text('رحلة مدرسية'), findsOneWidget);
    // A notice written in one language only shows that language.
    expect(find.text('Lina was absent'), findsOneWidget);
  });
}
