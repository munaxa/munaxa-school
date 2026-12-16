import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/config/flavor.dart';
import '../../core/theme/school_palette.dart';
import '../../core/widgets/code_boxes.dart';
import '../../data/auth/munaxa_sign_in.dart';
import '../../l10n/strings.dart';
import '../settings/locale_controller.dart';
import 'auth_controller.dart';
import 'auth_providers.dart';
import 'forgot_password_screen.dart';
import 'staff_sign_in_controller.dart';

/// The first screen: a light header with the Munaxa School logo and a faint Munaxa mark, and the
/// sign-in form on white below it (Daylight split, owner, 14 Dec 2026).
///
/// - **Staff apps (Munaxa Teacher, Munaxa Driver)** sign in with their Munaxa account on this
///   screen: email and password, then the two-step code (Identity ADR-0012), and School exchanges
///   the sign-in for its own session (ADR-0013). Microsoft or Google, setting two-step up and a
///   required password change open in the browser, because those pages must be shown as they are.
///   A build without Identity's address keeps the browser sign-in only.
/// - **Parent and student apps** sign in with the School password the school gave them.
///
/// On success the auth state changes and the router opens the app.
class LoginScreen extends ConsumerWidget {
  const LoginScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(stringsProvider);
    final config = AppConfig.instance;
    final Widget card;
    if (config.signsInOnOwnScreen) {
      card = const _StaffSignIn();
    } else if (config.signsInWithMunaxa) {
      card = const _BrowserSignIn();
    } else {
      card = const _SchoolPasswordSignIn();
    }
    final theme = Theme.of(context);
    final dark = theme.brightness == Brightness.dark;
    final scheme = theme.colorScheme;
    return Scaffold(
      backgroundColor: scheme.surface,
      body: ListView(
        padding: EdgeInsets.zero,
        children: [
          // The light header (Daylight split, owner, 14 Dec 2026): a pale wash of the School colour,
          // the logo, the app's name, a welcome and one line about the app, and the large faint
          // Munaxa mark on the right in both languages.
          DecoratedBox(
            decoration: BoxDecoration(
              gradient: LinearGradient(
                begin: Alignment.topLeft,
                end: Alignment.bottomRight,
                colors: [dark ? SchoolBrand.shade950 : SchoolBrand.shade50, scheme.surface],
              ),
            ),
            child: Stack(
              clipBehavior: Clip.hardEdge,
              children: [
                Positioned(
                  // The artwork has a margin around the mark: 300 here draws the mark ~175 high.
                  right: -90,
                  top: -10,
                  child: ExcludeSemantics(
                    child: Image.asset(
                      'assets/munaxa-symbol.png',
                      height: 300,
                      color: (dark ? SchoolBrand.shade400 : SchoolBrand.brand).withValues(alpha: 0.08),
                      colorBlendMode: BlendMode.srcIn,
                    ),
                  ),
                ),
                SafeArea(
                  bottom: false,
                  child: Center(
                    child: ConstrainedBox(
                      constraints: const BoxConstraints(maxWidth: 480),
                      child: Padding(
                        padding: const EdgeInsets.fromLTRB(24, 4, 24, 24),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.stretch,
                          children: [
                            const Align(alignment: AlignmentDirectional.centerEnd, child: _LanguageButton()),
                            const SizedBox(height: 4),
                            Align(
                              alignment: AlignmentDirectional.centerStart,
                              child: Semantics(
                                label: 'Munaxa School',
                                image: true,
                                child: Image.asset(
                                  // The platform's School lockup (@munaxa/platform), for the scheme.
                                  dark ? 'assets/munaxa-logo-dark.png' : 'assets/munaxa-logo-light.png',
                                  height: 44,
                                  fit: BoxFit.contain,
                                  filterQuality: FilterQuality.medium,
                                  excludeFromSemantics: true,
                                ),
                              ),
                            ),
                            const SizedBox(height: 24),
                            Text(
                              config.appName,
                              style: theme.textTheme.labelLarge
                                  ?.copyWith(color: dark ? SchoolBrand.shade300 : SchoolBrand.brand),
                            ),
                            const SizedBox(height: 4),
                            Semantics(
                              header: true,
                              child: Text(
                                s.t('auth.welcome'),
                                style: theme.textTheme.headlineSmall?.copyWith(
                                  color: dark ? scheme.onSurface : SchoolBrand.shade900,
                                  fontWeight: FontWeight.w700,
                                ),
                              ),
                            ),
                            const SizedBox(height: 4),
                            Text(
                              s.t('auth.tagline.${config.flavor.name}'),
                              style: theme.textTheme.bodyLarge?.copyWith(color: scheme.onSurfaceVariant),
                            ),
                          ],
                        ),
                      ),
                    ),
                  ),
                ),
              ],
            ),
          ),
          SafeArea(
            top: false,
            child: Center(
              child: ConstrainedBox(
                constraints: const BoxConstraints(maxWidth: 480),
                child: Padding(
                  padding: const EdgeInsets.fromLTRB(24, 8, 24, 24),
                  child: AnimatedSize(
                    duration: const Duration(milliseconds: 200),
                    alignment: Alignment.topCenter,
                    child: card,
                  ),
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }
}

/// English or Arabic, in the other language's own script.
class _LanguageButton extends ConsumerWidget {
  const _LanguageButton();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final isAr = ref.watch(localeProvider).languageCode == 'ar';
    return TextButton(
      onPressed: () => ref.read(localeProvider.notifier).toggle(),
      style: TextButton.styleFrom(foregroundColor: Theme.of(context).colorScheme.onSurfaceVariant),
      child: Text(
        isAr ? 'English' : 'العربية',
        style: const TextStyle(fontWeight: FontWeight.w600),
      ),
    );
  }
}

/// The text for an outcome code, from the form's own wording, then the browser sign-in's.
String outcomeText(AppStrings s, String code, {int? retryAfterSeconds}) {
  if (code == 'slow_down' && retryAfterSeconds != null && retryAfterSeconds > 0) {
    return s.f('auth.form.error.slow_down_seconds', {'n': '$retryAfterSeconds'});
  }
  for (final key in ['auth.form.error.$code', 'auth.munaxa.$code']) {
    final text = s.t(key);
    if (text != key) return text;
  }
  return s.t('auth.form.error.failed');
}

// -------------------------------------------------------------------------------------------------
// Staff: the Munaxa account on the app's own screen
// -------------------------------------------------------------------------------------------------

class _StaffSignIn extends ConsumerWidget {
  const _StaffSignIn();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final stage = ref.watch(staffSignInProvider.select((state) => state.stage));
    return switch (stage) {
      StaffSignInStage.password => const _StaffPasswordForm(),
      StaffSignInStage.twoStep => const _TwoStepForm(),
      StaffSignInStage.organization => const _OrganizationChoice(),
    };
  }
}

class _StaffPasswordForm extends ConsumerStatefulWidget {
  const _StaffPasswordForm();

  @override
  ConsumerState<_StaffPasswordForm> createState() => _StaffPasswordFormState();
}

class _StaffPasswordFormState extends ConsumerState<_StaffPasswordForm> {
  final _email = TextEditingController();
  final _organization = TextEditingController();
  final _number = TextEditingController();
  final _password = TextEditingController();
  final _numberFocus = FocusNode();
  final _passwordFocus = FocusNode();
  bool _hidden = true;
  String? _local;

  /// Staff with no email sign in with the school's organisation and their employee number
  /// (owner request, 2 Dec 2026; Identity ADR-0015). The phone remembers which way, and the
  /// organisation: after the first sign-in it shows as one line with "Change", like a connection
  /// setting, and only the number and password are asked.
  bool _byNumber = false;
  bool _editOrganization = true;

  @override
  void initState() {
    super.initState();
    ref.read(signInMemoryProvider).read().then((kept) {
      if (!mounted) return;
      setState(() {
        _byNumber = kept.byNumber;
        _organization.text = kept.organization;
        _editOrganization = kept.organization.isEmpty;
      });
    }, onError: (Object _) {});
  }

  @override
  void dispose() {
    _email.dispose();
    _organization.dispose();
    _number.dispose();
    _password.dispose();
    _numberFocus.dispose();
    _passwordFocus.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    final s = ref.read(stringsProvider);
    final organization = _organization.text.trim();
    final identifier = _byNumber ? _number.text.trim() : _email.text.trim();
    final password = _password.text;
    if (identifier.isEmpty || password.isEmpty || (_byNumber && organization.isEmpty)) {
      setState(() => _local = s.t(_byNumber ? 'auth.form.fillNumber' : 'auth.form.fillBoth'));
      return;
    }
    setState(() => _local = null);
    FocusScope.of(context).unfocus();
    final byNumber = _byNumber;
    await ref
        .read(staffSignInProvider.notifier)
        .signIn(identifier, password, organization: byNumber ? organization : null);
    if (!mounted) return;
    final after = ref.read(staffSignInProvider);
    if (after.error != null) {
      // A refused password is cleared, so it is not left on the screen; the address stays.
      _password.clear();
      HapticFeedback.heavyImpact();
    } else {
      // The password was right: remember how this phone signs in, and the organisation.
      await ref
          .read(signInMemoryProvider)
          .remember(byNumber: byNumber, organization: byNumber ? organization : null);
      if (byNumber && mounted) setState(() => _editOrganization = false);
      TextInput.finishAutofillContext();
    }
  }

  /// "Forgot your password?" on the app's own screens (Identity ADR-0014), never the browser; for
  /// staff with no email, the setup code their administrator gives them.
  Future<void> _forgot() => Navigator.of(context).push(
    MaterialPageRoute<void>(
      builder: (_) => _byNumber
          ? ForgotPasswordScreen.setupCode(
              organization: _organization.text.trim(),
              employeeNumber: _number.text.trim(),
            )
          : ForgotPasswordScreen(email: _email.text.trim()),
    ),
  );

  void _switch() => setState(() {
    _byNumber = !_byNumber;
    _local = null;
    _password.clear();
  });

  /// Microsoft or Google: the email typed here goes with it, so the browser opens at the
  /// organisation's own page and only the password is typed there (Identity ADR-0014).
  Future<void> _company() async {
    final email = _email.text.trim();
    if (!email.contains('@')) {
      setState(() => _local = ref.read(stringsProvider).t('auth.form.emailFirst'));
      return;
    }
    setState(() => _local = null);
    FocusScope.of(context).unfocus();
    _password.clear();
    await ref
        .read(staffSignInProvider.notifier)
        .continueInBrowser(email: email, language: ref.read(localeProvider).languageCode);
  }

  List<Widget> _numberFields(AppStrings s, {required bool enabled}) {
    final theme = Theme.of(context);
    final kept = !_editOrganization && _organization.text.trim().isNotEmpty;
    return [
      if (kept)
        Row(
          key: const ValueKey('staff-organization-kept'),
          children: [
            const Icon(Icons.apartment_outlined),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    s.t('auth.form.organization'),
                    style: theme.textTheme.bodySmall?.copyWith(
                      color: theme.colorScheme.onSurfaceVariant,
                    ),
                  ),
                  Text(
                    _organization.text.trim(),
                    style: theme.textTheme.bodyLarge,
                    textDirection: TextDirection.ltr,
                  ),
                ],
              ),
            ),
            TextButton(
              onPressed: enabled ? () => setState(() => _editOrganization = true) : null,
              child: Text(s.t('auth.form.change')),
            ),
          ],
        )
      else
        TextField(
          key: const ValueKey('staff-organization'),
          controller: _organization,
          enabled: enabled,
          keyboardType: TextInputType.url,
          textInputAction: TextInputAction.next,
          autocorrect: false,
          enableSuggestions: false,
          textDirection: TextDirection.ltr,
          decoration: InputDecoration(
            labelText: s.t('auth.form.organization'),
            helperText: s.t('auth.form.organizationHint'),
            prefixIcon: const Icon(Icons.apartment_outlined),
            border: const OutlineInputBorder(),
          ),
          onSubmitted: (_) => _numberFocus.requestFocus(),
        ),
      const SizedBox(height: 12),
      TextField(
        key: const ValueKey('staff-number'),
        controller: _number,
        focusNode: _numberFocus,
        enabled: enabled,
        keyboardType: TextInputType.visiblePassword,
        textInputAction: TextInputAction.next,
        autocorrect: false,
        enableSuggestions: false,
        textDirection: TextDirection.ltr,
        autofillHints: const [AutofillHints.username],
        inputFormatters: [LengthLimitingTextInputFormatter(64)],
        decoration: InputDecoration(
          labelText: s.t('auth.form.employeeNumber'),
          prefixIcon: const Icon(Icons.badge_outlined),
          border: const OutlineInputBorder(),
        ),
        onSubmitted: (_) => _passwordFocus.requestFocus(),
      ),
    ];
  }

  @override
  Widget build(BuildContext context) {
    final s = ref.watch(stringsProvider);
    final state = ref.watch(staffSignInProvider);
    final controller = ref.read(staffSignInProvider.notifier);
    final theme = Theme.of(context);
    final error = state.error;
    final errorText = error == null
        ? null
        : _byNumber && error == 'invalid_credentials'
        ? s.t('auth.form.numberNotMatching')
        : outcomeText(s, error, retryAfterSeconds: state.retryAfterSeconds);
    return AutofillGroup(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Semantics(
            header: true,
            child: Text(s.t('auth.form.title'), style: theme.textTheme.titleLarge),
          ),
          const SizedBox(height: 4),
          Text(
            s.t(_byNumber ? 'auth.form.numberBody' : 'auth.form.staffBody'),
            style: theme.textTheme.bodyMedium?.copyWith(color: theme.colorScheme.onSurfaceVariant),
          ),
          const SizedBox(height: 16),
          if (_byNumber)
            ..._numberFields(s, enabled: !state.busy)
          else
            TextField(
              key: const ValueKey('staff-email'),
              controller: _email,
              enabled: !state.busy,
              keyboardType: TextInputType.emailAddress,
              textInputAction: TextInputAction.next,
              autocorrect: false,
              enableSuggestions: false,
              textDirection: TextDirection.ltr,
              autofillHints: const [AutofillHints.email, AutofillHints.username],
              decoration: InputDecoration(
                labelText: s.t('auth.form.email'),
                prefixIcon: const Icon(Icons.mail_outline),
                border: const OutlineInputBorder(),
              ),
              onSubmitted: (_) => _passwordFocus.requestFocus(),
            ),
          const SizedBox(height: 12),
          TextField(
            key: const ValueKey('staff-password'),
            controller: _password,
            focusNode: _passwordFocus,
            enabled: !state.busy,
            obscureText: _hidden,
            keyboardType: TextInputType.visiblePassword,
            textInputAction: TextInputAction.done,
            autocorrect: false,
            enableSuggestions: false,
            textDirection: TextDirection.ltr,
            autofillHints: const [AutofillHints.password],
            decoration: InputDecoration(
              labelText: s.t('auth.password'),
              prefixIcon: const Icon(Icons.lock_outline),
              border: const OutlineInputBorder(),
              suffixIcon: IconButton(
                tooltip: s.t(_hidden ? 'auth.form.showPassword' : 'auth.form.hidePassword'),
                icon: Icon(_hidden ? Icons.visibility_outlined : Icons.visibility_off_outlined),
                onPressed: () => setState(() => _hidden = !_hidden),
              ),
            ),
            onSubmitted: (_) => _submit(),
          ),
          if (_local != null || errorText != null) ...[
            const SizedBox(height: 12),
            _ErrorBox(_local ?? errorText!),
          ],
          if (error != null && state.needsBrowser) ...[
            const SizedBox(height: 12),
            OutlinedButton(
              onPressed: state.busy ? null : controller.continueInBrowser,
              child: Text(s.t('auth.form.continueInBrowser')),
            ),
          ],
          const SizedBox(height: 16),
          FilledButton(
            key: const ValueKey('staff-sign-in'),
            onPressed: state.busy ? null : _submit,
            style: _bigButton,
            child: state.working ? _Busy(label: s.t('auth.signingIn')) : Text(s.t('auth.signIn')),
          ),
          Align(
            alignment: AlignmentDirectional.centerStart,
            child: TextButton(
              onPressed: state.busy ? null : _forgot,
              child: Text(s.t(_byNumber ? 'auth.form.haveSetupCode' : 'auth.form.forgot')),
            ),
          ),
          Align(
            alignment: AlignmentDirectional.centerStart,
            child: TextButton(
              key: const ValueKey('staff-switch'),
              onPressed: state.busy ? null : _switch,
              child: Text(s.t(_byNumber ? 'auth.form.withEmail' : 'auth.form.withNumber')),
            ),
          ),
          if (!_byNumber) ...[
            const SizedBox(height: 4),
            _OrDivider(label: s.t('auth.form.or')),
            const SizedBox(height: 12),
            OutlinedButton.icon(
              key: const ValueKey('staff-company'),
              onPressed: state.busy ? null : _company,
              style: _bigButton,
              icon: const Icon(Icons.open_in_new, size: 18),
              label: Text(
                s.t(state.inBrowser ? 'auth.form.waitingForBrowser' : 'auth.form.company'),
              ),
            ),
          ],
        ],
      ),
    );
  }
}

/// The two-step code from the authenticator app, or a recovery code.
class _TwoStepForm extends ConsumerStatefulWidget {
  const _TwoStepForm();

  @override
  ConsumerState<_TwoStepForm> createState() => _TwoStepFormState();
}

class _TwoStepFormState extends ConsumerState<_TwoStepForm> {
  final _code = TextEditingController();
  bool _recovery = false;

  @override
  void dispose() {
    _code.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    final value = _code.text.trim();
    if (value.isEmpty) return;
    final controller = ref.read(staffSignInProvider.notifier);
    if (_recovery) {
      await controller.submitTwoStep(recoveryCode: value);
    } else {
      if (value.length != 6) return;
      await controller.submitTwoStep(code: value);
    }
    if (!mounted) return;
    if (ref.read(staffSignInProvider).error != null) {
      _code.clear();
      HapticFeedback.heavyImpact();
    }
  }

  @override
  Widget build(BuildContext context) {
    final s = ref.watch(stringsProvider);
    final state = ref.watch(staffSignInProvider);
    final controller = ref.read(staffSignInProvider.notifier);
    final theme = Theme.of(context);
    final error = state.error;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        _StepHeader(
          title: s.t('auth.form.twoStepTitle'),
          backLabel: s.t('auth.form.back'),
          onBack: state.working ? null : controller.back,
        ),
        const SizedBox(height: 8),
        Text(
          s.t(_recovery ? 'auth.form.recoveryBody' : 'auth.form.twoStepBody'),
          style: theme.textTheme.bodyMedium?.copyWith(color: theme.colorScheme.onSurfaceVariant),
        ),
        const SizedBox(height: 16),
        if (_recovery)
          TextField(
            key: const ValueKey('two-step-true'),
            controller: _code,
            autofocus: true,
            enabled: !state.working,
            textAlign: TextAlign.center,
            textDirection: TextDirection.ltr,
            keyboardType: TextInputType.visiblePassword,
            inputFormatters: [LengthLimitingTextInputFormatter(40)],
            autocorrect: false,
            enableSuggestions: false,
            style: theme.textTheme.titleMedium,
            decoration: InputDecoration(
              labelText: s.t('auth.form.recoveryCode'),
              floatingLabelAlignment: FloatingLabelAlignment.center,
              border: const OutlineInputBorder(),
            ),
            onSubmitted: (_) => _submit(),
          )
        else ...[
          // Six rounded gray boxes, a dash in the middle, no coloured ring (owner, 16 Dec 2026).
          ExcludeSemantics(
            child: Text(
              s.t('auth.form.code'),
              style: theme.textTheme.bodyMedium?.copyWith(fontWeight: FontWeight.w500),
            ),
          ),
          const SizedBox(height: 8),
          CodeBoxes(
            key: const ValueKey('two-step-false'),
            controller: _code,
            label: s.t('auth.form.code'),
            enabled: !state.working,
            // Six digits are the whole code: no need to reach for the button.
            onChanged: (value) {
              if (value.length == 6) _submit();
            },
            onSubmitted: (_) => _submit(),
          ),
        ],
        if (error != null) ...[
          const SizedBox(height: 12),
          _ErrorBox(outcomeText(s, error, retryAfterSeconds: state.retryAfterSeconds)),
        ],
        if (error != null && state.needsBrowser) ...[
          const SizedBox(height: 12),
          OutlinedButton(
            onPressed: state.busy ? null : controller.continueInBrowser,
            child: Text(s.t('auth.form.continueInBrowser')),
          ),
        ],
        const SizedBox(height: 16),
        FilledButton(
          onPressed: state.working ? null : _submit,
          style: _bigButton,
          child: state.working
              ? _Busy(label: s.t('auth.signingIn'))
              : Text(s.t('auth.form.verify')),
        ),
        const SizedBox(height: 4),
        TextButton(
          onPressed: state.working
              ? null
              : () => setState(() {
                  _recovery = !_recovery;
                  _code.clear();
                }),
          child: Text(s.t(_recovery ? 'auth.form.useAuthenticator' : 'auth.form.useRecovery')),
        ),
      ],
    );
  }
}

/// The person's own organisations, after their password was proven.
class _OrganizationChoice extends ConsumerWidget {
  const _OrganizationChoice();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(stringsProvider);
    final state = ref.watch(staffSignInProvider);
    final controller = ref.read(staffSignInProvider.notifier);
    final theme = Theme.of(context);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        _StepHeader(
          title: s.t('auth.form.chooseTitle'),
          backLabel: s.t('auth.form.back'),
          onBack: state.working ? null : controller.back,
        ),
        const SizedBox(height: 8),
        Text(
          s.t('auth.form.chooseBody'),
          style: theme.textTheme.bodyMedium?.copyWith(color: theme.colorScheme.onSurfaceVariant),
        ),
        if (state.error != null) ...[
          const SizedBox(height: 12),
          _ErrorBox(outcomeText(s, state.error!)),
        ],
        const SizedBox(height: 12),
        for (final option in state.organizations)
          Padding(
            padding: const EdgeInsets.only(bottom: 8),
            child: OutlinedButton(
              onPressed: state.working ? null : () => controller.pickOrganization(option.key),
              style: OutlinedButton.styleFrom(
                alignment: AlignmentDirectional.centerStart,
                padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 12),
              ),
              child: Row(
                children: [
                  CircleAvatar(
                    radius: 16,
                    backgroundColor: theme.colorScheme.primaryContainer,
                    child: Text(
                      option.name.characters.first.toUpperCase(),
                      style: TextStyle(color: theme.colorScheme.onPrimaryContainer),
                    ),
                  ),
                  const SizedBox(width: 12),
                  Expanded(child: Text(option.name, style: theme.textTheme.titleSmall)),
                  const Icon(Icons.chevron_right),
                ],
              ),
            ),
          ),
      ],
    );
  }
}

// -------------------------------------------------------------------------------------------------
// Staff, in a build with no sign-in screen of its own: the browser
// -------------------------------------------------------------------------------------------------

class _BrowserSignIn extends ConsumerStatefulWidget {
  const _BrowserSignIn();

  @override
  ConsumerState<_BrowserSignIn> createState() => _BrowserSignInState();
}

class _BrowserSignInState extends ConsumerState<_BrowserSignIn> {
  final _school = TextEditingController();
  bool _withCode = false;
  bool _loading = false;
  String? _error;

  @override
  void dispose() {
    _school.dispose();
    super.dispose();
  }

  Future<void> _signIn() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      await ref
          .read(authControllerProvider.notifier)
          .signInWithMunaxa(school: _withCode ? _school.text.trim() : '');
    } on MunaxaSignInException catch (e) {
      setState(() => _error = e.code);
    } on Object {
      setState(() => _error = 'failed');
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final s = ref.watch(stringsProvider);
    final theme = Theme.of(context);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Semantics(
          header: true,
          child: Text(s.t('auth.form.title'), style: theme.textTheme.titleLarge),
        ),
        const SizedBox(height: 4),
        Text(
          s.t('auth.form.staffBody'),
          style: theme.textTheme.bodyMedium?.copyWith(color: theme.colorScheme.onSurfaceVariant),
        ),
        const SizedBox(height: 16),
        if (_withCode) ...[
          TextField(
            controller: _school,
            autocorrect: false,
            decoration: InputDecoration(
              labelText: s.t('auth.schoolCode'),
              border: const OutlineInputBorder(),
            ),
          ),
          const SizedBox(height: 12),
        ],
        if (_error != null) ...[_ErrorBox(outcomeText(s, _error!)), const SizedBox(height: 12)],
        FilledButton(
          onPressed: _loading ? null : _signIn,
          style: _bigButton,
          child: Text(s.t(_loading ? 'auth.form.waitingForBrowser' : 'auth.signInWithMunaxa')),
        ),
        if (!_withCode)
          Align(
            alignment: AlignmentDirectional.centerStart,
            child: TextButton(
              onPressed: () => setState(() => _withCode = true),
              child: Text(s.t('auth.form.haveSchoolCode')),
            ),
          ),
      ],
    );
  }
}

// -------------------------------------------------------------------------------------------------
// Parents and students: the School password
// -------------------------------------------------------------------------------------------------

class _SchoolPasswordSignIn extends ConsumerStatefulWidget {
  const _SchoolPasswordSignIn();

  @override
  ConsumerState<_SchoolPasswordSignIn> createState() => _SchoolPasswordSignInState();
}

class _SchoolPasswordSignInState extends ConsumerState<_SchoolPasswordSignIn> {
  final _formKey = GlobalKey<FormState>();
  final _school = TextEditingController();
  final _identifier = TextEditingController();
  final _password = TextEditingController();
  final _passwordFocus = FocusNode();
  bool _withCode = false;
  bool _hidden = true;
  bool _loading = false;
  String? _error;

  @override
  void dispose() {
    _school.dispose();
    _identifier.dispose();
    _password.dispose();
    _passwordFocus.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    if (!_formKey.currentState!.validate()) return;
    FocusScope.of(context).unfocus();
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final school = _school.text.trim();
      await ref
          .read(authControllerProvider.notifier)
          .login(
            identifier: _identifier.text.trim(),
            password: _password.text,
            tenantSlug: _withCode && school.isNotEmpty ? school : null,
          );
      TextInput.finishAutofillContext();
    } on Object {
      _password.clear();
      HapticFeedback.heavyImpact();
      setState(() => _error = ref.read(stringsProvider).t('auth.signInFailed'));
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final s = ref.watch(stringsProvider);
    final theme = Theme.of(context);
    return Form(
      key: _formKey,
      child: AutofillGroup(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Semantics(
              header: true,
              child: Text(s.t('auth.form.title'), style: theme.textTheme.titleLarge),
            ),
            const SizedBox(height: 16),
            if (_withCode) ...[
              TextFormField(
                controller: _school,
                autocorrect: false,
                textDirection: TextDirection.ltr,
                decoration: InputDecoration(
                  labelText: s.t('auth.schoolCode'),
                  prefixIcon: const Icon(Icons.school_outlined),
                  border: const OutlineInputBorder(),
                ),
              ),
              const SizedBox(height: 12),
            ],
            TextFormField(
              controller: _identifier,
              enabled: !_loading,
              keyboardType: TextInputType.emailAddress,
              textInputAction: TextInputAction.next,
              autocorrect: false,
              enableSuggestions: false,
              textDirection: TextDirection.ltr,
              autofillHints: const [AutofillHints.username, AutofillHints.email],
              decoration: InputDecoration(
                labelText: s.t('auth.identifier'),
                prefixIcon: const Icon(Icons.person_outline),
                border: const OutlineInputBorder(),
              ),
              validator: (v) =>
                  (v == null || v.trim().isEmpty) ? s.t('auth.identifierRequired') : null,
              onFieldSubmitted: (_) => _passwordFocus.requestFocus(),
            ),
            const SizedBox(height: 12),
            TextFormField(
              controller: _password,
              focusNode: _passwordFocus,
              enabled: !_loading,
              obscureText: _hidden,
              keyboardType: TextInputType.visiblePassword,
              textInputAction: TextInputAction.done,
              autocorrect: false,
              enableSuggestions: false,
              textDirection: TextDirection.ltr,
              autofillHints: const [AutofillHints.password],
              decoration: InputDecoration(
                labelText: s.t('auth.password'),
                prefixIcon: const Icon(Icons.lock_outline),
                border: const OutlineInputBorder(),
                suffixIcon: IconButton(
                  tooltip: s.t(_hidden ? 'auth.form.showPassword' : 'auth.form.hidePassword'),
                  icon: Icon(_hidden ? Icons.visibility_outlined : Icons.visibility_off_outlined),
                  onPressed: () => setState(() => _hidden = !_hidden),
                ),
              ),
              validator: (v) => (v == null || v.isEmpty) ? s.t('auth.passwordRequired') : null,
              onFieldSubmitted: (_) => _submit(),
            ),
            if (_error != null) ...[const SizedBox(height: 12), _ErrorBox(_error!)],
            const SizedBox(height: 16),
            FilledButton(
              onPressed: _loading ? null : _submit,
              style: _bigButton,
              child: _loading ? _Busy(label: s.t('auth.signingIn')) : Text(s.t('auth.signIn')),
            ),
            if (!_withCode)
              Align(
                alignment: AlignmentDirectional.centerStart,
                child: TextButton(
                  onPressed: () => setState(() => _withCode = true),
                  child: Text(s.t('auth.form.haveSchoolCode')),
                ),
              ),
          ],
        ),
      ),
    );
  }
}

// -------------------------------------------------------------------------------------------------
// Pieces
// -------------------------------------------------------------------------------------------------

final ButtonStyle _bigButton = ButtonStyle(
  minimumSize: WidgetStateProperty.all(const Size.fromHeight(52)),
  shape: WidgetStateProperty.all(RoundedRectangleBorder(borderRadius: BorderRadius.circular(14))),
);

class _StepHeader extends StatelessWidget {
  const _StepHeader({required this.title, required this.backLabel, required this.onBack});

  final String title;
  final String backLabel;
  final VoidCallback? onBack;

  @override
  Widget build(BuildContext context) {
    return Row(
      children: [
        IconButton(tooltip: backLabel, onPressed: onBack, icon: const BackButtonIcon()),
        const SizedBox(width: 4),
        Expanded(
          child: Semantics(
            header: true,
            child: Text(title, style: Theme.of(context).textTheme.titleLarge),
          ),
        ),
      ],
    );
  }
}

class _OrDivider extends StatelessWidget {
  const _OrDivider({required this.label});

  final String label;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Row(
      children: [
        const Expanded(child: Divider()),
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: 12),
          child: Text(
            label,
            style: theme.textTheme.bodySmall?.copyWith(color: theme.colorScheme.onSurfaceVariant),
          ),
        ),
        const Expanded(child: Divider()),
      ],
    );
  }
}

class _Busy extends StatelessWidget {
  const _Busy({required this.label});

  final String label;

  @override
  Widget build(BuildContext context) {
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        SizedBox(
          width: 18,
          height: 18,
          child: CircularProgressIndicator(
            strokeWidth: 2,
            color: DefaultTextStyle.of(context).style.color,
          ),
        ),
        const SizedBox(width: 12),
        Text(label),
      ],
    );
  }
}

class _ErrorBox extends StatelessWidget {
  const _ErrorBox(this.text);

  final String text;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    return Semantics(
      liveRegion: true,
      child: Container(
        padding: const EdgeInsets.all(12),
        decoration: BoxDecoration(
          color: scheme.errorContainer,
          borderRadius: BorderRadius.circular(12),
        ),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Icon(Icons.error_outline, size: 18, color: scheme.onErrorContainer),
            const SizedBox(width: 8),
            Expanded(
              child: Text(
                text,
                style: Theme.of(context).textTheme.bodyMedium
                    ?.copyWith(color: scheme.onErrorContainer),
              ),
            ),
          ],
        ),
      ),
    );
  }
}
