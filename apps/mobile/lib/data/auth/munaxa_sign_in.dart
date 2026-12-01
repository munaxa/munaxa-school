import 'dart:convert';
import 'dart:math';

import 'package:crypto/crypto.dart';

/// "Sign in with Munaxa" for the staff apps (teacher, driver) (RFC 8252: the system browser, never a web view).
///
/// The app makes a PKCE verifier, opens School's
/// `/auth/identity/start?school=<code>&app=<challenge>&return=<its address>` in the system browser, and Munaxa Identity
/// signs the person in there. School then sends the browser back to the app's return address with
/// a sealed hand-off, which only this app can redeem, because only it holds the verifier
/// (`POST /auth/identity/app-session`). The person never types a School password.
class MunaxaSignIn {
  MunaxaSignIn({required this.apiBaseUrl, required this.returnAddress});

  /// School's API base, e.g. `https://school.test.munaxa.com/api/v1`.
  final String apiBaseUrl;

  /// Where School sends the browser back: its `IDENTITY_APP_REDIRECT_URI`.
  final Uri returnAddress;

  /// A fresh RFC 7636 verifier: 32 random bytes, base64url without padding (43 characters).
  static String newVerifier([Random? random]) {
    final source = random ?? Random.secure();
    final bytes = List<int>.generate(32, (_) => source.nextInt(256));
    return base64Url.encode(bytes).replaceAll('=', '');
  }

  /// The S256 challenge for [verifier].
  static String challengeFor(String verifier) =>
      base64Url.encode(sha256.convert(ascii.encode(verifier)).bytes).replaceAll('=', '');

  /// The page the system browser opens. [school] may be empty.
  /// With [loginHint] (the work email typed in the app) School asks Identity to go straight to that
  /// company's Microsoft or Google page (Identity ADR-0014), so only the password is typed there.
  Uri startAddress({
    String school = '',
    required String verifier,
    String? loginHint,
    String? language,
  }) {
    final base = Uri.parse(apiBaseUrl.endsWith('/') ? apiBaseUrl : '$apiBaseUrl/');
    return base
        .resolve('auth/identity/start')
        .replace(
          queryParameters: {
            // No code: Identity signs the person in to their own organisation, and School finds
            // its school (where the deployment needs no school code).
            if (school.trim().isNotEmpty) 'school': school.trim().toLowerCase(),
            'app': challengeFor(verifier),
            // Which app this is (teacher, driver…): School returns only to an address it lists.
            'return': returnAddress.toString(),
            if (loginHint != null && loginHint.trim().isNotEmpty) 'login_hint': loginHint.trim(),
            if (language != null) 'lang': language,
          },
        );
  }

  /// What School sent back to the app: a hand-off to redeem, or why the sign-in stopped.
  MunaxaReturn readReturn(String address) {
    final uri = Uri.parse(address);
    if (uri.scheme != returnAddress.scheme ||
        uri.host != returnAddress.host ||
        uri.path != returnAddress.path) {
      return const MunaxaReturn.failed('failed');
    }
    // School answers in the fragment, which never reaches a server.
    final answer = uri.fragment.isEmpty
        ? const <String, String>{}
        : Uri.splitQueryString(uri.fragment);
    final handoff = answer['handoff'];
    if (handoff != null && handoff.isNotEmpty) return MunaxaReturn.handoff(handoff);
    return MunaxaReturn.failed(answer['error'] ?? 'failed');
  }
}

/// School's answer at the return address.
class MunaxaReturn {
  const MunaxaReturn.handoff(String this.handoff) : error = null;
  const MunaxaReturn.failed(String this.error) : handoff = null;

  final String? handoff;

  /// `failed`, `unavailable`, `no-account`, `blocked`, `mfa-required`, `unverified-email`,
  /// `company-not-offered` or `company-failed` (School's outcomes).
  final String? error;
}

/// A sign-in with Munaxa that did not end in a session; [code] is School's outcome.
class MunaxaSignInException implements Exception {
  const MunaxaSignInException(this.code);

  final String code;

  @override
  String toString() => 'MunaxaSignInException($code)';
}
