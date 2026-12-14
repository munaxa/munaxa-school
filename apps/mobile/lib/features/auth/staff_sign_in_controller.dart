import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/config/flavor.dart';
import '../../data/auth/auth_api.dart';
import '../../data/auth/identity_form.dart';
import '../../data/auth/munaxa_sign_in.dart';
import 'auth_controller.dart';
import 'auth_providers.dart';

/// Identity's sign-in form client for this build, or null when the staff app signs in in the
/// browser only (no `IDENTITY_URL`).
final identityFormProvider = Provider<IdentityForm?>((ref) {
  final config = AppConfig.instance;
  final url = config.identityUrl;
  if (url == null || !config.signsInOnOwnScreen) return null;
  return IdentityForm(identityUrl: url, clientId: config.identityClientId);
});

/// Where the staff sign-in screen is: the email and password, the two-step code, or the person's
/// organisations.
enum StaffSignInStage { password, twoStep, organization }

class StaffSignInState {
  const StaffSignInState({
    this.stage = StaffSignInStage.password,
    this.challenge,
    this.choice,
    this.organizations = const [],
    this.working = false,
    this.inBrowser = false,
    this.error,
    this.retryAfterSeconds,
  });

  final StaffSignInStage stage;
  final String? challenge;
  final String? choice;
  final List<OrganizationOption> organizations;

  /// A step is with Identity or School: the buttons show as busy and nothing else is sent.
  final bool working;

  /// The browser is open (Microsoft or Google, or a step only the browser can do).
  final bool inBrowser;

  /// Why the last step did not move on: an Identity code (`invalid_credentials`, `invalid_code`,
  /// `slow_down`, `two_step_setup_required`…), a School outcome (`no-account`, `mfa-required`…),
  /// `offline` or `cancelled`.
  final String? error;
  final int? retryAfterSeconds;

  bool get busy => working || inBrowser;

  /// Errors the app cannot solve on its own screens: setting two-step up, a required password
  /// change, or a School administrator who needs two-step first. The browser can.
  bool get needsBrowser => const {
    'two_step_setup_required',
    'password_change_required',
    'mfa-required',
    // The company signs this person in with a passkey only (Identity ADR-0018, School ADR-0004):
    // Identity's page in the browser offers it.
    'passkey_required',
  }.contains(error);
}

/// The staff apps' own sign-in screen (Identity ADR-0012, School via ADR-0013).
///
/// 1. Email and password to Identity; it answers tokens, or asks for the two-step code or which
///    organisation. 2. The code (or a recovery code) or the organisation. 3. Identity's access token
///    goes straight to School, which exchanges it once and answers School's token pair; only that
///    pair is kept (in the keystore). Identity's tokens stay in memory for that one call, and are
///    revoked if School does not take them.
class StaffSignInController extends Notifier<StaffSignInState> {
  @override
  StaffSignInState build() => const StaffSignInState();

  /// The email and password, or (with [organization]) the employee number and password. The
  /// password is passed straight to Identity and kept nowhere.
  Future<void> signIn(String identifier, String password, {String? organization}) =>
      _step((form) => form.password(identifier, password, organization: organization));

  /// The six-digit code from the authenticator app, or a recovery code.
  Future<void> submitTwoStep({String? code, String? recoveryCode}) async {
    final challenge = state.challenge;
    if (challenge == null) return;
    await _step((form) => form.twoStep(challenge, code: code, recoveryCode: recoveryCode));
  }

  /// The organisation the person picked from their own list.
  Future<void> pickOrganization(String key) async {
    final choice = state.choice;
    if (choice == null) return;
    await _step((form) => form.organization(choice, key));
  }

  /// Back to the email and password.
  void back() {
    if (state.working) return;
    state = const StaffSignInState();
  }

  /// Microsoft or Google, setting two-step up, or a password change: School's sign-in in the system
  /// browser (no school code), ending in the same School session. With [email] (typed on the
  /// sign-in screen) it is Microsoft or Google: the browser opens at that company's page, for the
  /// password only (Identity ADR-0014).
  Future<void> continueInBrowser({String? email, String? language}) async {
    if (state.busy) return;
    state = StaffSignInState(inBrowser: true, retryAfterSeconds: state.retryAfterSeconds);
    try {
      await ref
          .read(authControllerProvider.notifier)
          .signInWithMunaxa(loginHint: email, language: language);
      state = const StaffSignInState();
    } on MunaxaSignInException catch (e) {
      state = StaffSignInState(error: e.code);
    } on Object {
      state = const StaffSignInState(error: 'failed');
    }
  }

  Future<void> _step(Future<FormAnswer> Function(IdentityForm form) call) async {
    final form = ref.read(identityFormProvider);
    if (form == null || state.busy) return;
    final before = state;
    state = StaffSignInState(
      stage: before.stage,
      challenge: before.challenge,
      choice: before.choice,
      organizations: before.organizations,
      working: true,
    );
    final answer = await call(form);
    final tokens = answer.tokens;
    if (tokens != null) {
      await _exchange(form, tokens);
      return;
    }
    if (answer.challenge != null) {
      state = StaffSignInState(stage: StaffSignInStage.twoStep, challenge: answer.challenge);
    } else if (answer.choice != null) {
      state = StaffSignInState(
        stage: StaffSignInStage.organization,
        choice: answer.choice,
        organizations: answer.organizations,
      );
    } else {
      final error = answer.error ?? 'failed';
      // A spent or expired step starts again from the password; a wrong code stays on the code.
      final restart =
          error == 'expired' || error == 'locked' || before.stage == StaffSignInStage.password;
      state = restart
          ? StaffSignInState(error: error, retryAfterSeconds: answer.retryAfterSeconds)
          : StaffSignInState(
              stage: before.stage,
              challenge: before.challenge,
              choice: before.choice,
              organizations: before.organizations,
              error: error,
              retryAfterSeconds: answer.retryAfterSeconds,
            );
    }
  }

  /// Identity signed the person in: School turns it into its own session, at once.
  Future<void> _exchange(IdentityForm form, IdentityTokens tokens) async {
    final api = ref.read(authApiProvider);
    TokenPair? pair;
    try {
      pair = await api.appSignIn(identityAccessToken: tokens.accessToken);
      await ref.read(authControllerProvider.notifier).acceptSession(pair);
      state = const StaffSignInState();
    } on AppSignInRefused catch (e) {
      // School did not take it: Identity's session for it must not outlive the attempt.
      await form.revoke(tokens);
      state = StaffSignInState(error: e.code);
    } on Object {
      // School's pair may already be stored when reading the person failed: end it at School too,
      // not only on the phone, so it does not stay valid until it expires.
      final issued = pair;
      if (issued != null) {
        try {
          await api.logout(issued.refreshToken);
        } on Object {
          // Offline: School's session ends when its refresh token expires.
        }
      }
      await ref.read(tokenStorageProvider).clear();
      await form.revoke(tokens);
      state = const StaffSignInState(error: 'failed');
    }
  }
}

final staffSignInProvider = NotifierProvider<StaffSignInController, StaffSignInState>(
  StaffSignInController.new,
);
