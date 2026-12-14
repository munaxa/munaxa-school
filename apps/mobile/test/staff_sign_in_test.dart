import 'dart:convert';

import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:munaxa_mobile/app.dart';
import 'package:munaxa_mobile/core/config/flavor.dart';
import 'package:munaxa_mobile/data/auth/auth_api.dart';
import 'package:munaxa_mobile/data/auth/identity_form.dart';
import 'package:munaxa_mobile/data/auth/sign_in_memory.dart';
import 'package:munaxa_mobile/data/auth/token_storage.dart';
import 'package:munaxa_mobile/features/auth/auth_controller.dart';
import 'package:munaxa_mobile/features/auth/auth_providers.dart';
import 'package:munaxa_mobile/features/auth/staff_sign_in_controller.dart';
import 'package:munaxa_mobile/features/settings/two_step_screen.dart';

const _identity = 'https://id.test.munaxa.com';
const _password = 'Correct-Horse-Battery';

class _MemoryTokenStorage implements TokenStorage {
  String? access;
  String? refresh;
  final saved = <String>[];
  @override
  Future<String?> readAccess() async => access;
  @override
  Future<String?> readRefresh() async => refresh;
  @override
  Future<void> save({required String access, required String refresh}) async {
    this.access = access;
    this.refresh = refresh;
    saved
      ..add(access)
      ..add(refresh);
  }

  @override
  Future<void> clear() async {
    access = null;
    refresh = null;
  }
}

/// Stands in for Munaxa Identity's native routes: records every request, answers like Identity.
class _FakeIdentity extends Interceptor {
  final requests = <RequestOptions>[];
  bool twoStep = false;
  bool organizations = false;
  int wrongCodes = 0;

  /// Two-step settings and the forgotten password (Identity ADR-0014).
  bool enrolled = false;
  String? newPassword;

  /// The company signs this person in with a passkey only (Identity ADR-0018).
  bool passkeyOnly = false;

  Map<String, Object?> body(int index) => requests[index].data as Map<String, Object?>;

  @override
  void onRequest(RequestOptions options, RequestInterceptorHandler handler) {
    requests.add(options);
    final data = (options.data as Map<String, Object?>?) ?? const <String, Object?>{};
    Response<Object?> answer(
      int status,
      Map<String, Object?> json, [
      Map<String, List<String>>? headers,
    ]) => Response<Object?>(
      requestOptions: options,
      statusCode: status,
      data: json,
      headers: Headers.fromMap(headers ?? const {}),
    );
    const tokens = {
      'access_token': 'identity.access.token',
      'token_type': 'Bearer',
      'expires_in': 300,
      'refresh_token': 'identity-refresh-token',
      'organization': 'munaxa-group',
    };
    switch (options.path) {
      case '/api/auth/native/password':
        if (passkeyOnly) return handler.resolve(answer(400, {'error': 'passkey_required'}));
        if (data['password'] != _password) {
          return handler.resolve(answer(400, {'error': 'invalid_credentials'}));
        }
        if (organizations) {
          return handler.resolve(
            answer(200, {
              'next': 'choose_organization',
              'choice': 'choice-token-1234567890',
              'organizations': [
                {'key': 'munaxa-group', 'name': 'Munaxa Demo School'},
                {'key': 'other-org', 'name': 'Other'},
              ],
              'expires_in': 300,
            }),
          );
        }
        if (twoStep) {
          return handler.resolve(
            answer(200, {
              'next': 'two_step',
              'challenge': 'challenge-token-1234567890',
              'expires_in': 300,
            }),
          );
        }
        return handler.resolve(answer(200, tokens));
      case '/api/auth/native/organization':
        return handler.resolve(answer(200, tokens));
      case '/api/auth/native/two-step':
        if (data['code'] != '123456') {
          wrongCodes++;
          return handler.resolve(answer(400, {'error': 'invalid_code'}));
        }
        return handler.resolve(answer(200, tokens));
      case '/api/auth/native/revoke':
        return handler.resolve(answer(200, {}));
      case '/api/auth/native/password-reset':
        return handler.resolve(answer(200, {'ok': true, 'expires_in': 1800}));
      case '/api/auth/native/password-reset/code':
        if (data['code'] != '12345678') {
          return handler.resolve(answer(400, {'error': 'invalid_code'}));
        }
        return handler.resolve(
          answer(200, {
            'reset_token': 'reset-token',
            'organization': 'munaxa-group',
            'expires_in': 1800,
          }),
        );
      case '/api/auth/native/setup-code':
        if (data['code'] != '87654321' ||
            data['organization'] != 'al-noor' ||
            data['employee_number'] != 'D-17') {
          return handler.resolve(answer(400, {'error': 'invalid_code'}));
        }
        return handler.resolve(
          answer(200, {
            'reset_token': 'reset-token',
            'organization': 'al-noor',
            'expires_in': 1800,
          }),
        );
      case '/api/auth/native/password-reset/new-password':
        if (data['reset_token'] != 'reset-token') {
          return handler.resolve(answer(400, {'error': 'expired'}));
        }
        newPassword = data['password'] as String?;
        return handler.resolve(answer(200, {'ok': true}));
    }
    if (options.path.startsWith('/api/auth/native/account/')) {
      if (options.headers['authorization'] != 'Bearer identity.access.token') {
        return handler.resolve(answer(401, {'error': 'invalid_token'}));
      }
      switch (options.path.replaceFirst('/api/auth/native/account/', '')) {
        case 'two-step':
          return handler.resolve(
            answer(200, {
              'available': true,
              'enabled': enrolled,
              'required': false,
              'recovery_codes_left': enrolled ? 10 : null,
              'confirmed': true,
              'has_password': true,
            }),
          );
        case 'two-step/setup':
          return handler.resolve(
            answer(200, {'secret': 'JBSWY3DPEHPK3PXP', 'uri': 'otpauth://totp/Munaxa:t?secret=X'}),
          );
        case 'two-step/confirm':
          if (data['code'] != '123456') {
            return handler.resolve(answer(400, {'error': 'invalid_code'}));
          }
          enrolled = true;
          return handler.resolve(
            answer(200, {
              'recovery_codes': ['aaaa-bbbb', 'cccc-dddd'],
            }),
          );
        case 'two-step/off':
          enrolled = false;
          return handler.resolve(answer(200, {'ok': true}));
      }
    }
    handler.resolve(answer(404, {}));
  }
}

/// Stands in for School's API: the exchange, and who is signed in.
class _FakeSchool extends AuthApi {
  _FakeSchool() : super(Dio());
  final exchanged = <String>[];
  final loggedOut = <String>[];
  String? refuseWith;
  bool meFails = false;

  @override
  Future<void> logout(String refreshToken) async => loggedOut.add(refreshToken);

  @override
  Future<TokenPair> appSignIn({required String identityAccessToken}) async {
    exchanged.add(identityAccessToken);
    final code = refuseWith;
    if (code != null) throw AppSignInRefused(code);
    return const TokenPair(
      accessToken: 'school-access',
      refreshToken: 'school-refresh',
      expiresIn: 900,
    );
  }

  @override
  Future<Principal> me() async {
    if (meFails) throw DioException(requestOptions: RequestOptions(path: '/auth/me'));
    return _principal;
  }
}

const _principal = Principal(
  userId: 'u1',
  tenantId: 't1',
  isPlatform: false,
  roles: ['Teacher'],
  permissions: [],
);

void main() {
  late _FakeIdentity identity;
  late _FakeSchool school;
  late _MemoryTokenStorage storage;
  late MemorySignInMemory memory;
  late ProviderContainer container;

  setUp(() {
    AppConfig.init(
      const AppConfig(
        flavor: Flavor.teacher,
        appName: 'Munaxa Teacher',
        apiBaseUrl: 'https://school.test.munaxa.com/api/v1',
        munaxaSignInReturn: 'com.munaxa.teacher://signed-in',
        identityUrl: _identity,
      ),
    );
    identity = _FakeIdentity();
    school = _FakeSchool();
    storage = _MemoryTokenStorage();
    memory = MemorySignInMemory();
    final dio = Dio(BaseOptions(baseUrl: _identity, validateStatus: (_) => true))
      ..interceptors.add(identity);
    container = ProviderContainer(
      overrides: [
        identityFormProvider.overrideWithValue(
          IdentityForm(identityUrl: _identity, clientId: 'school-mobile', dio: dio),
        ),
        authApiProvider.overrideWithValue(school),
        tokenStorageProvider.overrideWithValue(storage),
        signInMemoryProvider.overrideWithValue(memory),
      ],
    );
  });
  tearDown(() => container.dispose());

  StaffSignInController controller() => container.read(staffSignInProvider.notifier);
  StaffSignInState state() => container.read(staffSignInProvider);

  test('signs in with the email and password, and keeps only School’s session', () async {
    await controller().signIn(' teacher@school.example ', _password);

    expect(identity.requests, hasLength(1));
    final sent = identity.requests.single;
    expect(sent.path, '/api/auth/native/password');
    expect(sent.data, {
      'client_id': 'school-mobile',
      'identifier': 'teacher@school.example',
      'password': _password,
    });
    expect(sent.headers['content-type'], 'application/json');
    expect(sent.headers['user-agent'], startsWith('MunaxaSchool/1 ('));
    // Identity's access token goes to School, once; only School's pair is stored.
    expect(school.exchanged, ['identity.access.token']);
    expect(storage.saved, ['school-access', 'school-refresh']);
    expect(storage.saved.join(), isNot(contains(_password)));
    expect(storage.saved.join(), isNot(contains('identity')));
    expect(container.read(authControllerProvider), isA<AuthAuthenticated>());
    expect(state().error, isNull);
  });

  test(
    'answers a wrong password without telling which part was wrong, and sends nothing to School',
    () async {
      await controller().signIn('teacher@school.example', 'wrong');
      expect(state().error, 'invalid_credentials');
      expect(state().stage, StaffSignInStage.password);
      expect(school.exchanged, isEmpty);
      expect(storage.saved, isEmpty);
    },
  );

  test(
    'asks for the two-step code on the same device, and stays on it after a wrong one',
    () async {
      identity.twoStep = true;
      await controller().signIn('teacher@school.example', _password);
      expect(state().stage, StaffSignInStage.twoStep);
      expect(school.exchanged, isEmpty);

      await controller().submitTwoStep(code: '000000');
      expect(state().stage, StaffSignInStage.twoStep);
      expect(state().error, 'invalid_code');

      await controller().submitTwoStep(code: '123456');
      expect(identity.body(2), {
        'client_id': 'school-mobile',
        'challenge': 'challenge-token-1234567890',
        'code': '123456',
      });
      // The same device name on every step: Identity binds the challenge to it.
      expect(identity.requests.map((r) => r.headers['user-agent']).toSet(), hasLength(1));
      expect(school.exchanged, ['identity.access.token']);
      expect(container.read(authControllerProvider), isA<AuthAuthenticated>());
    },
  );

  test('lets the person pick their school’s organisation', () async {
    identity.organizations = true;
    await controller().signIn('teacher@school.example', _password);
    expect(state().stage, StaffSignInStage.organization);
    expect(state().organizations.map((o) => o.name), ['Munaxa Demo School', 'Other']);
    await controller().pickOrganization('munaxa-group');
    expect(identity.body(1), {
      'client_id': 'school-mobile',
      'choice': 'choice-token-1234567890',
      'organization': 'munaxa-group',
    });
    expect(container.read(authControllerProvider), isA<AuthAuthenticated>());
  });

  test('when School refuses, says why, stores nothing and ends the Identity session', () async {
    school.refuseWith = 'no-account';
    await controller().signIn('teacher@school.example', _password);
    expect(state().error, 'no-account');
    expect(storage.saved, isEmpty);
    expect(identity.requests.last.path, '/api/auth/native/revoke');
    expect(identity.requests.last.data, {
      'access_token': 'identity.access.token',
      'refresh_token': 'identity-refresh-token',
    });
    expect(container.read(authControllerProvider), isNot(isA<AuthAuthenticated>()));
  });

  test('when reading the person fails after School signed in, ends School’s session too', () async {
    school.meFails = true;
    await controller().signIn('teacher@school.example', _password);
    expect(state().error, 'failed');
    expect(school.loggedOut, ['school-refresh']);
    expect(storage.access, isNull);
    expect(storage.refresh, isNull);
    expect(identity.requests.last.path, '/api/auth/native/revoke');
  });

  test('uses the browser instead when School’s API is not https', () {
    AppConfig.init(
      const AppConfig(
        flavor: Flavor.teacher,
        appName: 'Munaxa Teacher',
        apiBaseUrl: 'http://school.test.munaxa.com/api/v1',
        munaxaSignInReturn: 'com.munaxa.teacher://signed-in',
        identityUrl: _identity,
      ),
    );
    expect(AppConfig.instance.signsInOnOwnScreen, isFalse);
    final plain = ProviderContainer();
    addTearDown(plain.dispose);
    expect(plain.read(identityFormProvider), isNull);
  });

  test('sends somebody whose company asks for a passkey to the browser, where it is offered', () async {
    identity.passkeyOnly = true;
    await controller().signIn('teacher@school.example', _password);
    expect(state().error, 'passkey_required');
    expect(state().needsBrowser, isTrue);
    expect(school.exchanged, isEmpty);
  });

  test('sends School administrators without two-step to the browser to set it up', () async {
    school.refuseWith = 'mfa-required';
    await controller().signIn('admin@school.example', _password);
    expect(state().needsBrowser, isTrue);
  });

  test('reads Identity’s limits and no connection as such', () async {
    final limited = IdentityForm(
      identityUrl: _identity,
      clientId: 'school-mobile',
      dio: Dio(BaseOptions(baseUrl: _identity, validateStatus: (_) => true))
        ..interceptors.add(
          InterceptorsWrapper(
            onRequest: (options, handler) => handler.resolve(
              Response<Object?>(
                requestOptions: options,
                statusCode: 429,
                data: jsonDecode('{"code":"RATE_LIMITED"}'),
                headers: Headers.fromMap({
                  'retry-after': ['42'],
                }),
              ),
            ),
          ),
        ),
    );
    final answer = await limited.password('a@b.example', 'x');
    expect(answer.error, 'slow_down');
    expect(answer.retryAfterSeconds, 42);

    final offline = IdentityForm(
      identityUrl: _identity,
      clientId: 'school-mobile',
      dio: Dio(BaseOptions(baseUrl: _identity))
        ..interceptors.add(
          InterceptorsWrapper(
            onRequest: (options, handler) => handler.reject(
              DioException(requestOptions: options, type: DioExceptionType.connectionError),
            ),
          ),
        ),
    );
    expect((await offline.password('a@b.example', 'x')).error, 'offline');
  });

  test('refuses an Identity address that is not https', () {
    expect(AppConfig.identityFrom(''), isNull);
    expect(AppConfig.identityFrom('https://id.test.munaxa.com/'), 'https://id.test.munaxa.com');
    for (final bad in [
      'http://id.test.munaxa.com',
      'id.test.munaxa.com',
      'https://u:p@id.example',
      'https://id.example?x=1',
    ]) {
      expect(() => AppConfig.identityFrom(bad), throwsArgumentError, reason: bad);
    }
  });

  testWidgets('the whole sign-in on screen: password, two-step code, then the app', (tester) async {
    identity.twoStep = true;
    await tester.pumpWidget(
      UncontrolledProviderScope(container: container, child: const MunaxaApp()),
    );
    await tester.pumpAndSettle();

    await tester.enterText(find.byKey(const ValueKey('staff-email')), 'teacher@school.example');
    await tester.enterText(find.byKey(const ValueKey('staff-password')), _password);
    await tester.tap(find.byKey(const ValueKey('staff-sign-in')));
    await tester.pumpAndSettle();

    expect(find.text('Two-step verification'), findsOneWidget);
    await tester.enterText(find.byKey(const ValueKey('two-step-false')), '123456');
    await tester.pumpAndSettle();

    expect(container.read(authControllerProvider), isA<AuthAuthenticated>());
  });

  group('staff with no email (owner request 2 Dec 2026, Identity ADR-0015)', () {
    testWidgets('signs in with the organisation, the employee number and the password', (
      tester,
    ) async {
      await tester.pumpWidget(
        UncontrolledProviderScope(container: container, child: const MunaxaApp()),
      );
      await tester.pumpAndSettle();
      await tester.ensureVisible(find.byKey(const ValueKey('staff-switch')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('staff-switch')));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('staff-email')), findsNothing);
      // Microsoft or Google needs an email: not offered here.
      expect(find.byKey(const ValueKey('staff-company')), findsNothing);

      await tester.enterText(find.byKey(const ValueKey('staff-organization')), ' al-noor ');
      await tester.enterText(find.byKey(const ValueKey('staff-number')), 'D-17');
      await tester.enterText(find.byKey(const ValueKey('staff-password')), _password);
      await tester.ensureVisible(find.byKey(const ValueKey('staff-sign-in')));
      await tester.tap(find.byKey(const ValueKey('staff-sign-in')));
      await tester.pumpAndSettle();

      final sent = identity.requests.firstWhere((r) => r.path == '/api/auth/native/password');
      expect((sent.data as Map)['identifier'], 'D-17');
      expect((sent.data as Map)['organization'], 'al-noor');
      expect(container.read(authControllerProvider), isA<AuthAuthenticated>());
      // The phone remembers the way and the organisation, like a connection setting.
      expect(memory.byNumber, isTrue);
      expect(memory.organization, 'al-noor');
    });

    testWidgets('a remembered phone asks only for the number and password', (tester) async {
      memory
        ..byNumber = true
        ..organization = 'al-noor';
      await tester.pumpWidget(
        UncontrolledProviderScope(container: container, child: const MunaxaApp()),
      );
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('staff-organization')), findsNothing);
      expect(find.byKey(const ValueKey('staff-organization-kept')), findsOneWidget);
      expect(find.text('al-noor'), findsOneWidget);
      expect(find.byKey(const ValueKey('staff-number')), findsOneWidget);

      await tester.enterText(find.byKey(const ValueKey('staff-number')), 'D-17');
      await tester.enterText(find.byKey(const ValueKey('staff-password')), 'wrong');
      await tester.ensureVisible(find.byKey(const ValueKey('staff-sign-in')));
      await tester.tap(find.byKey(const ValueKey('staff-sign-in')));
      await tester.pumpAndSettle();
      expect(
        find.text('That organisation, employee number and password do not match.'),
        findsOneWidget,
      );

      await tester.ensureVisible(find.text('Change'));
      await tester.tap(find.text('Change'));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('staff-organization')), findsOneWidget);
    });

    testWidgets('first time: the setup code from the administrator, then their own password', (
      tester,
    ) async {
      memory
        ..byNumber = true
        ..organization = 'al-noor';
      await tester.pumpWidget(
        UncontrolledProviderScope(container: container, child: const MunaxaApp()),
      );
      await tester.pumpAndSettle();
      await tester.enterText(find.byKey(const ValueKey('staff-number')), 'D-17');
      const link = 'First time, or have a setup code from your administrator?';
      final button = find.widgetWithText(TextButton, link);
      await tester.ensureVisible(button);
      await tester.pumpAndSettle();
      await tester.tap(button);
      await tester.pumpAndSettle();
      expect(find.text('Set up your password'), findsOneWidget);
      // The organisation and number come along from the sign-in screen.
      expect(find.text('al-noor'), findsOneWidget);
      expect(find.text('D-17'), findsOneWidget);

      await tester.enterText(find.byKey(const ValueKey('setup-code')), '11111111');
      await tester.tap(find.text('Verify'));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('reset-new')), findsNothing);

      await tester.enterText(find.byKey(const ValueKey('setup-code')), '87654321');
      await tester.tap(find.text('Verify'));
      await tester.pumpAndSettle();
      final sent = identity.requests.lastWhere((r) => r.path == '/api/auth/native/setup-code');
      expect((sent.data as Map)['employee_number'], 'D-17');

      await tester.enterText(find.byKey(const ValueKey('reset-new')), 'A-new-password-1');
      await tester.enterText(find.byKey(const ValueKey('reset-repeat')), 'A-new-password-1');
      await tester.tap(find.text('Save password'));
      await tester.pumpAndSettle();
      expect(identity.newPassword, 'A-new-password-1');
      expect((identity.requests.last.data as Map)['organization'], 'al-noor');
    });
  });

  testWidgets('Microsoft or Google asks for the email first (Identity ADR-0014)', (tester) async {
    await tester.pumpWidget(
      UncontrolledProviderScope(container: container, child: const MunaxaApp()),
    );
    await tester.pumpAndSettle();
    await tester.ensureVisible(find.byKey(const ValueKey('staff-company')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('staff-company')));
    await tester.pumpAndSettle();
    expect(find.textContaining('Type your email first'), findsOneWidget);
    expect(state().inBrowser, isFalse);
  });

  testWidgets('forgot password: email, emailed code, new password, all in the app', (tester) async {
    await tester.pumpWidget(
      UncontrolledProviderScope(container: container, child: const MunaxaApp()),
    );
    await tester.pumpAndSettle();
    await tester.enterText(find.byKey(const ValueKey('staff-email')), 'teacher@school.example');
    await tester.ensureVisible(find.text('Forgot your password?'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Forgot your password?'));
    await tester.pumpAndSettle();
    expect(find.text('Reset your password'), findsOneWidget);

    await tester.tap(find.text('Email me a code'));
    await tester.pumpAndSettle();
    expect(identity.requests.last.path, '/api/auth/native/password-reset');
    expect((identity.requests.last.data as Map)['identifier'], 'teacher@school.example');

    await tester.enterText(find.byKey(const ValueKey('reset-code')), '00000000');
    await tester.pumpAndSettle();
    expect(find.textContaining('code'), findsWidgets);
    await tester.enterText(find.byKey(const ValueKey('reset-code')), '12345678');
    await tester.pumpAndSettle();

    await tester.enterText(find.byKey(const ValueKey('reset-new')), 'A-new-password-1');
    await tester.enterText(find.byKey(const ValueKey('reset-repeat')), 'A-new-password-1');
    await tester.tap(find.text('Save password'));
    await tester.pumpAndSettle();
    expect(identity.newPassword, 'A-new-password-1');
    expect(find.text('Your password is changed. Sign in with it now.'), findsOneWidget);
  });

  testWidgets('two-step: signs in to Munaxa on the screen, turns it on, then off', (tester) async {
    await tester.pumpWidget(
      UncontrolledProviderScope(
        container: container,
        child: const MaterialApp(home: TwoStepScreen()),
      ),
    );
    await tester.pumpAndSettle();
    await tester.enterText(find.byKey(const ValueKey('two-step-email')), 'teacher@school.example');
    await tester.enterText(find.byKey(const ValueKey('two-step-password')), _password);
    await tester.tap(find.text('Continue'));
    await tester.pumpAndSettle();
    expect(find.text('Off'), findsOneWidget);

    await tester.tap(find.text('Turn on two-step verification'));
    await tester.pumpAndSettle();
    expect(find.text('JBSW Y3DP EHPK 3PXP'), findsOneWidget);
    await tester.enterText(find.byKey(const ValueKey('two-step-setup-code')), '123456');
    await tester.tap(find.text('Verify'));
    await tester.pumpAndSettle();
    expect(identity.enrolled, isTrue);
    expect(find.text('aaaa-bbbb'), findsOneWidget);
    await tester.tap(find.text('Done'));
    await tester.pumpAndSettle();
    expect(find.text('On'), findsOneWidget);

    await tester.tap(find.text('Turn off two-step verification'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Turn off'));
    await tester.pumpAndSettle();
    expect(identity.enrolled, isFalse);

    // Leaving the screen ends the Identity session it made.
    await tester.pumpWidget(const SizedBox());
    await tester.pumpAndSettle();
    expect(identity.requests.last.path, '/api/auth/native/revoke');
  });

  testWidgets('a wrong password is cleared and explained, in Arabic too', (tester) async {
    await tester.pumpWidget(
      UncontrolledProviderScope(container: container, child: const MunaxaApp()),
    );
    await tester.pumpAndSettle();

    await tester.enterText(find.byKey(const ValueKey('staff-email')), 'teacher@school.example');
    await tester.enterText(find.byKey(const ValueKey('staff-password')), 'wrong');
    await tester.tap(find.byKey(const ValueKey('staff-sign-in')));
    await tester.pumpAndSettle();
    expect(find.textContaining('don’t match'), findsOneWidget);
    final password = tester.widget<TextField>(find.byKey(const ValueKey('staff-password')));
    expect(password.controller!.text, isEmpty);

    await tester.tap(find.text('العربية'));
    await tester.pumpAndSettle();
    expect(find.text('تسجيل الدخول عبر Microsoft أو Google'), findsOneWidget);
    // "Munaxa" stays in Latin letters in Arabic.
    expect(find.textContaining('Munaxa'), findsWidgets);
  });
}
