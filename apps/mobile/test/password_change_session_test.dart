import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:munaxa_mobile/core/config/flavor.dart';
import 'package:munaxa_mobile/data/auth/auth_api.dart';
import 'package:munaxa_mobile/data/auth/token_storage.dart';
import 'package:munaxa_mobile/features/auth/auth_controller.dart';
import 'package:munaxa_mobile/features/auth/auth_providers.dart';

/// A parent's first sign-in hands out a session marked "must change password". School ends every
/// session on a password change, so the app must not keep that session afterwards: it signs in
/// again with the new password, or goes back to the sign-in screen.

class _MemoryTokenStorage implements TokenStorage {
  String? access;
  String? refresh;
  @override
  Future<String?> readAccess() async => access;
  @override
  Future<String?> readRefresh() async => refresh;
  @override
  Future<void> save({required String access, required String refresh}) async {
    this.access = access;
    this.refresh = refresh;
  }

  @override
  Future<void> clear() async {
    access = null;
    refresh = null;
  }
}

class _FakeSchool extends AuthApi {
  _FakeSchool() : super(Dio());
  final logins = <Map<String, String?>>[];
  String password = 'Temporary-1';
  bool firstLogin = true;

  @override
  Future<TokenPair> login({
    required String identifier,
    required String password,
    String? tenantSlug,
  }) async {
    logins.add({'identifier': identifier, 'password': password, 'tenantSlug': tenantSlug});
    if (password != this.password) {
      throw DioException(requestOptions: RequestOptions(path: '/auth/login'));
    }
    final n = logins.length;
    return TokenPair(
      accessToken: 'access-$n',
      refreshToken: 'refresh-$n',
      expiresIn: 900,
      mustChangePassword: firstLogin,
    );
  }

  @override
  Future<Principal> me() async => const Principal(
        userId: 'u1',
        tenantId: 't1',
        isPlatform: false,
        roles: ['Parent'],
        permissions: [],
      );
}

void main() {
  late _FakeSchool school;
  late _MemoryTokenStorage storage;
  late ProviderContainer container;

  setUp(() {
    AppConfig.init(
      const AppConfig(
        flavor: Flavor.parent,
        appName: 'Munaxa Parent',
        apiBaseUrl: 'https://school.test.munaxa.com/api/v1',
      ),
    );
    school = _FakeSchool();
    storage = _MemoryTokenStorage();
    container = ProviderContainer(
      overrides: [
        authApiProvider.overrideWithValue(school),
        tokenStorageProvider.overrideWithValue(storage),
      ],
    );
  });
  tearDown(() => container.dispose());

  AuthController controller() => container.read(authControllerProvider.notifier);
  AuthStatus status() => container.read(authControllerProvider);

  test('after the first password change the app signs in again with the new password', () async {
    await controller().login(
      identifier: 'fadi@school.example',
      password: 'Temporary-1',
      tenantSlug: 'nakheel',
    );
    expect((status() as AuthAuthenticated).mustChangePassword, isTrue);
    expect(storage.access, 'access-1');

    // School accepted the change: the old password and every old session are gone.
    school
      ..password = 'New-Password-2'
      ..firstLogin = false;
    await controller().passwordChanged('New-Password-2');

    expect(school.logins.last, {
      'identifier': 'fadi@school.example',
      'password': 'New-Password-2',
      'tenantSlug': 'nakheel',
    });
    expect(storage.access, 'access-2', reason: 'the marked session is replaced');
    final now = status();
    expect(now, isA<AuthAuthenticated>());
    expect((now as AuthAuthenticated).mustChangePassword, isFalse);
  });

  test('if signing in again fails, the session ends and the sign-in screen opens', () async {
    await controller().login(identifier: 'fadi@school.example', password: 'Temporary-1');
    school.password = 'Something-else';
    await controller().passwordChanged('New-Password-2');

    expect(status(), isA<AuthUnauthenticated>());
    expect(storage.access, isNull);
    expect(storage.refresh, isNull);
  });

  test('without a password sign-in in this session, the session ends', () async {
    await controller().acceptSession(
      const TokenPair(accessToken: 'a', refreshToken: 'r', expiresIn: 900),
    );
    await controller().passwordChanged('New-Password-2');

    expect(school.logins, isEmpty);
    expect(status(), isA<AuthUnauthenticated>());
    expect(storage.access, isNull);
  });
}
