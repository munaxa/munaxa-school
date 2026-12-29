import 'dart:io' show Platform;

import 'package:dio/dio.dart';

/// Munaxa Identity's in-app sign-in form (Identity ADR-0012), as the School staff apps use it.
///
/// The email and password, then the two-step code (or the organisation the person picks), go to
/// Identity's `/api/auth/native/*` routes as JSON. Identity runs its ordinary sign-in on them:
/// lockout, rate limits, and one answer for a wrong address and a wrong password. When it signs the
/// person in it answers Identity tokens, which the app hands at once to School to exchange for a
/// School session (`POST /auth/identity/app-sign-in`, Identity ADR-0013); the app never keeps them.
///
/// The password is sent once, to Identity over TLS, and is never kept, logged or stored.
class IdentityForm {
  IdentityForm({required String identityUrl, required this.clientId, Dio? dio})
    : _dio =
          dio ??
          Dio(
            BaseOptions(
              baseUrl: identityUrl,
              connectTimeout: const Duration(seconds: 15),
              receiveTimeout: const Duration(seconds: 20),
              // Answers are read whatever their status: Identity's refusals are JSON too.
              validateStatus: (_) => true,
              responseType: ResponseType.json,
            ),
          );

  final String clientId;
  final Dio _dio;

  /// The same on every call: Identity ties a two-step challenge to the device that asked for it, and
  /// lists the session under this name.
  static final Map<String, String> headers = {
    'content-type': 'application/json',
    'accept': 'application/json',
    'user-agent': 'MunaxaSchool/1 (${_platform()})',
  };

  static String _platform() {
    try {
      return Platform.isIOS ? 'iPhone' : 'Android';
    } on Object {
      return 'mobile';
    }
  }

  /// The email and password typed on the sign-in screen; or, with [organization], the employee
  /// number and password of staff with no email (Identity ADR-0015: no `@` means a number, looked
  /// up only inside that organisation).
  Future<FormAnswer> password(String identifier, String password, {String? organization}) =>
      _post('/api/auth/native/password', {
        'client_id': clientId,
        'identifier': identifier.trim(),
        'password': password,
        if (organization != null) 'organization': organization.trim(),
      });

  /// The organisation the person picked from their own list.
  Future<FormAnswer> organization(String choice, String organization) => _post(
    '/api/auth/native/organization',
    {'client_id': clientId, 'choice': choice, 'organization': organization},
  );

  /// The six-digit code, or a recovery code.
  Future<FormAnswer> twoStep(String challenge, {String? code, String? recoveryCode}) =>
      _post('/api/auth/native/two-step', {
        'client_id': clientId,
        'challenge': challenge,
        if (code != null) 'code': code,
        if (recoveryCode != null) 'recovery_code': recoveryCode,
      });

  // -----------------------------------------------------------------------------------------------
  // Forgotten password, by an emailed code (Identity ADR-0014). No session.

  /// Emails an 8-digit code. Identity answers the same whether or not the address has an account.
  Future<AccountAnswer> requestPasswordReset(String identifier, {String? language}) => _account(
    'password-reset',
    body: {'identifier': identifier.trim(), if (language != null) 'lang': language},
  );

  /// The emailed code, exchanged for a one-time reset token.
  Future<AccountAnswer> redeemResetCode(String identifier, String code) => _account(
    'password-reset/code',
    body: {'identifier': identifier.trim(), 'code': code.replaceAll(RegExp(r'\s'), '')},
  );

  /// A one-time setup code the person's administrator gave them in School, for staff with no
  /// email (Identity ADR-0015), exchanged for a one-time reset token like an emailed code.
  Future<AccountAnswer> redeemSetupCode({
    required String organization,
    required String employeeNumber,
    required String code,
  }) => _account(
    'setup-code',
    body: {
      'organization': organization.trim(),
      'employee_number': employeeNumber.trim(),
      'code': code.replaceAll(RegExp(r'\s'), ''),
    },
  );

  /// The new password. Every session of the Munaxa account ends.
  Future<AccountAnswer> setNewPassword({
    required String organization,
    required String resetToken,
    required String password,
  }) => _account(
    'password-reset/new-password',
    body: {'organization': organization, 'reset_token': resetToken, 'password': password},
  );

  // -----------------------------------------------------------------------------------------------
  // Two-step settings (Identity ADR-0014), with the Identity access token of a sign-in made on the
  // settings screen itself (School keeps only its own session).

  Future<AccountAnswer> twoStepStatus(String accessToken) =>
      _account('account/two-step', accessToken: accessToken);

  Future<AccountAnswer> startTwoStep(String accessToken) =>
      _account('account/two-step/setup', accessToken: accessToken, body: {});

  Future<AccountAnswer> confirmTwoStep(String accessToken, String code) =>
      _account('account/two-step/confirm', accessToken: accessToken, body: {'code': code});

  Future<AccountAnswer> turnOffTwoStep(String accessToken) =>
      _account('account/two-step/off', accessToken: accessToken, body: {});

  Future<AccountAnswer> newRecoveryCodes(String accessToken) =>
      _account('account/two-step/recovery-codes', accessToken: accessToken, body: {});

  /// Change my Munaxa password (Identity `account/password`): the current one, then the new one.
  /// Every Identity session of the account ends; School's own session on this phone does not.
  Future<AccountAnswer> changePassword(
    String accessToken, {
    required String currentPassword,
    required String newPassword,
  }) => _account(
    'account/password',
    accessToken: accessToken,
    body: {'current_password': currentPassword, 'new_password': newPassword},
  );

  Future<AccountAnswer> _account(
    String route, {
    String? accessToken,
    Map<String, String>? body,
  }) async {
    final Response<Object?> response;
    final options = Options(
      headers: {...headers, if (accessToken != null) 'authorization': 'Bearer $accessToken'},
    );
    try {
      response = body == null
          ? await _dio.get<Object?>(
              '/api/auth/native/$route',
              queryParameters: {'client_id': clientId},
              options: options,
            )
          : await _dio.post<Object?>(
              '/api/auth/native/$route',
              data: {'client_id': clientId, ...body},
              options: options,
            );
    } on Object {
      return const AccountAnswer.unreachable();
    }
    final status = response.statusCode ?? 0;
    final data = response.data;
    final json = data is Map ? data.cast<String, Object?>() : const <String, Object?>{};
    if (status == 200) return AccountAnswer(200, json);
    if (status == 0 || status >= 500) return const AccountAnswer.unreachable();
    final error = json['error'];
    return AccountAnswer(
      status,
      json,
      error: error is String ? error : (status == 429 ? 'slow_down' : 'failed'),
      retryAfterSeconds: int.tryParse(response.headers.value('retry-after') ?? ''),
    );
  }

  /// Ends the Identity session of a sign-in School did not take. Best effort: nothing is kept on
  /// the phone either way, and School's exchange has usually ended it already.
  Future<void> revoke(IdentityTokens tokens) async {
    try {
      await _dio.post<Object?>(
        '/api/auth/native/revoke',
        data: {'access_token': tokens.accessToken, 'refresh_token': tokens.refreshToken},
        options: Options(headers: headers),
      );
    } on Object {
      // Offline: the session ends at Identity when its tokens expire.
    }
  }

  Future<FormAnswer> _post(String path, Map<String, String> body) async {
    final Response<Object?> response;
    try {
      response = await _dio.post<Object?>(
        path,
        data: body,
        options: Options(headers: headers),
      );
    } on Object {
      return const FormAnswer.unreachable();
    }
    final status = response.statusCode ?? 0;
    final data = response.data;
    final json = data is Map ? data.cast<String, Object?>() : const <String, Object?>{};
    if (status == 200) {
      final tokens = IdentityTokens.fromJson(json);
      if (tokens != null) return FormAnswer.granted(tokens);
      final next = json['next'];
      final challenge = json['challenge'];
      if (next == 'two_step' && challenge is String) return FormAnswer.twoStep(challenge);
      final choice = json['choice'];
      final list = json['organizations'];
      if (next == 'choose_organization' && choice is String && list is List) {
        final options = [
          for (final item in list.whereType<Map<Object?, Object?>>())
            if (item['key'] is String)
              OrganizationOption(
                key: item['key']! as String,
                name: item['name'] is String ? item['name']! as String : item['key']! as String,
              ),
        ];
        if (options.isNotEmpty) return FormAnswer.chooseOrganization(choice, options);
      }
      return const FormAnswer.refused('failed');
    }
    if (status == 0 || status >= 500) return const FormAnswer.unreachable();
    final error = json['error'];
    final retryAfter = int.tryParse(response.headers.value('retry-after') ?? '');
    // Identity's own limits answer `slow_down`; the edge limit in front of it answers 429 with a
    // `code` instead. Both mean the same to the person: wait, then try again.
    final code = error is String ? error : (status == 429 ? 'slow_down' : 'failed');
    return FormAnswer.refused(code, retryAfterSeconds: retryAfter);
  }
}

/// What a password reset or two-step settings route answered.
class AccountAnswer {
  const AccountAnswer(this.status, this.body, {this.error, this.retryAfterSeconds});
  const AccountAnswer.unreachable()
    : status = 0,
      body = const {},
      error = 'offline',
      retryAfterSeconds = null;

  /// The HTTP status; 0 when Identity could not be reached (or answered 5xx).
  final int status;
  final Map<String, Object?> body;

  /// Identity's error code (`invalid_code`, `confirm_required`, ...), or `offline`.
  final String? error;
  final int? retryAfterSeconds;

  bool get ok => status == 200;

  String? text(String key) => body[key] is String ? body[key]! as String : null;
  bool flag(String key) => body[key] == true;
  int? number(String key) => body[key] is num ? (body[key]! as num).toInt() : null;
  List<String> texts(String key) => body[key] is List
      ? [
          for (final item in body[key]! as List)
            if (item is String) item,
        ]
      : const [];
}

/// Identity's tokens for one sign-in, held in memory only until School exchanges them.
class IdentityTokens {
  const IdentityTokens({required this.accessToken, required this.refreshToken});

  final String accessToken;
  final String refreshToken;

  static IdentityTokens? fromJson(Map<String, Object?> json) {
    final access = json['access_token'];
    final refresh = json['refresh_token'];
    if (access is! String || refresh is! String || access.isEmpty) return null;
    return IdentityTokens(accessToken: access, refreshToken: refresh);
  }

  @override
  String toString() => 'IdentityTokens(…)';
}

/// One organisation the person may sign in to, by its name.
class OrganizationOption {
  const OrganizationOption({required this.key, required this.name});

  final String key;
  final String name;
}

/// What a step of the form answered: tokens, the next step, or why it stopped.
class FormAnswer {
  const FormAnswer.granted(IdentityTokens this.tokens)
    : challenge = null,
      choice = null,
      organizations = const [],
      error = null,
      retryAfterSeconds = null;
  const FormAnswer.twoStep(String this.challenge)
    : tokens = null,
      choice = null,
      organizations = const [],
      error = null,
      retryAfterSeconds = null;
  const FormAnswer.chooseOrganization(String this.choice, this.organizations)
    : tokens = null,
      challenge = null,
      error = null,
      retryAfterSeconds = null;
  const FormAnswer.refused(String this.error, {this.retryAfterSeconds})
    : tokens = null,
      challenge = null,
      choice = null,
      organizations = const [];
  const FormAnswer.unreachable()
    : tokens = null,
      challenge = null,
      choice = null,
      organizations = const [],
      error = 'offline',
      retryAfterSeconds = null;

  final IdentityTokens? tokens;
  final String? challenge;
  final String? choice;
  final List<OrganizationOption> organizations;

  /// Identity's error code (`invalid_credentials`, `invalid_code`, `slow_down`, ...) or `offline`.
  final String? error;
  final int? retryAfterSeconds;
}
