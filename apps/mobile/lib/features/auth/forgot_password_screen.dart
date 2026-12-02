import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/security/app_lock.dart';
import '../../data/auth/identity_form.dart';
import '../../l10n/strings.dart';
import '../settings/locale_controller.dart';
import 'login_screen.dart' show outcomeText;
import 'staff_sign_in_controller.dart';

enum _Stage { email, setup, code, password, done }

/// "Forgot your password?" for the staff apps, on the app's own screens (Identity ADR-0014): the
/// email, the 8-digit code Identity emails, then the new password. Nothing opens in the browser.
///
/// Staff with no email (Identity ADR-0015) use [ForgotPasswordScreen.setupCode] instead: the
/// organisation, their employee number and the one-time setup code their administrator gave them,
/// then the new password.
///
/// The reset token Identity gives for a right code lives only in this screen's memory, and the new
/// password is sent once and never kept.
class ForgotPasswordScreen extends ConsumerStatefulWidget {
  const ForgotPasswordScreen({super.key, this.email = ''})
    : forSetupCode = false,
      organization = '',
      employeeNumber = '';

  const ForgotPasswordScreen.setupCode({
    super.key,
    this.organization = '',
    this.employeeNumber = '',
  }) : forSetupCode = true,
       email = '';

  final String email;
  final bool forSetupCode;
  final String organization;
  final String employeeNumber;

  @override
  ConsumerState<ForgotPasswordScreen> createState() => _ForgotPasswordScreenState();
}

class _ForgotPasswordScreenState extends ConsumerState<ForgotPasswordScreen> {
  late final _email = TextEditingController(text: widget.email);
  late final _givenOrganization = TextEditingController(text: widget.organization);
  late final _number = TextEditingController(text: widget.employeeNumber);
  final _code = TextEditingController();
  final _password = TextEditingController();
  final _repeat = TextEditingController();
  late _Stage _stage = _first;

  _Stage get _first => widget.forSetupCode ? _Stage.setup : _Stage.email;
  bool _working = false;
  bool _hidden = true;
  String? _error;
  String? _resetToken;
  String? _organization;
  bool _lockOn = false;

  @override
  void initState() {
    super.initState();
    // The new password stays out of screenshots and the recent-apps preview.
    _lockOn = ref.read(appLockProvider).enabled;
    unawaited(SecureScreen.set(true));
  }

  @override
  void dispose() {
    unawaited(SecureScreen.set(_lockOn));
    _email.dispose();
    _givenOrganization.dispose();
    _number.dispose();
    _code.dispose();
    _password.dispose();
    _repeat.dispose();
    super.dispose();
  }

  AppStrings get _s => ref.read(stringsProvider);

  Future<void> _run(Future<void> Function(IdentityForm form) step) async {
    final form = ref.read(identityFormProvider);
    if (form == null || _working) return;
    setState(() {
      _working = true;
      _error = null;
    });
    try {
      await step(form);
    } finally {
      if (mounted) setState(() => _working = false);
    }
  }

  String _message(AccountAnswer answer) =>
      outcomeText(_s, answer.error ?? 'failed', retryAfterSeconds: answer.retryAfterSeconds);

  Future<void> _sendCode() async {
    final email = _email.text.trim();
    if (!email.contains('@')) {
      setState(() => _error = _s.t('reset.emailBody'));
      return;
    }
    final language = ref.read(localeProvider).languageCode;
    await _run((form) async {
      final answer = await form.requestPasswordReset(email, language: language);
      if (!mounted) return;
      setState(() {
        if (answer.ok) {
          _code.clear();
          _stage = _Stage.code;
        } else {
          _error = _message(answer);
        }
      });
    });
  }

  Future<void> _checkCode() async {
    final code = _code.text.replaceAll(RegExp(r'\s'), '');
    if (code.length != 8) return;
    await _run((form) async {
      final answer = await form.redeemResetCode(_email.text, code);
      if (!mounted) return;
      _code.clear();
      final token = answer.text('reset_token');
      final organization = answer.text('organization');
      setState(() {
        if (answer.ok && token != null && organization != null) {
          _resetToken = token;
          _organization = organization;
          _stage = _Stage.password;
        } else {
          HapticFeedback.heavyImpact();
          _error = _message(answer);
        }
      });
    });
  }

  /// The organisation, the employee number and the administrator's setup code.
  Future<void> _checkSetupCode() async {
    final organization = _givenOrganization.text.trim();
    final number = _number.text.trim();
    final code = _code.text.replaceAll(RegExp(r'\s'), '');
    if (organization.isEmpty || number.isEmpty || code.length != 8) {
      setState(() => _error = _s.t('reset.setupBody'));
      return;
    }
    await _run((form) async {
      final answer = await form.redeemSetupCode(
        organization: organization,
        employeeNumber: number,
        code: code,
      );
      if (!mounted) return;
      _code.clear();
      final token = answer.text('reset_token');
      final named = answer.text('organization');
      setState(() {
        if (answer.ok && token != null && named != null) {
          _resetToken = token;
          _organization = named;
          _stage = _Stage.password;
        } else {
          HapticFeedback.heavyImpact();
          _error = _message(answer);
        }
      });
    });
  }

  Future<void> _save() async {
    final password = _password.text;
    if (password.isEmpty) return;
    if (password != _repeat.text) {
      setState(() => _error = _s.t('reset.differ'));
      return;
    }
    final token = _resetToken;
    final organization = _organization;
    if (token == null || organization == null) return;
    await _run((form) async {
      final answer = await form.setNewPassword(
        organization: organization,
        resetToken: token,
        password: password,
      );
      if (!mounted) return;
      setState(() {
        if (answer.ok) {
          _resetToken = null;
          _password.clear();
          _repeat.clear();
          _stage = _Stage.done;
          return;
        }
        if (answer.error == 'expired') {
          // Spent or ended: start again from the email (or the setup code).
          _resetToken = null;
          _password.clear();
          _repeat.clear();
          _stage = _first;
        }
        _error = _message(answer);
      });
    });
  }

  @override
  Widget build(BuildContext context) {
    final s = ref.watch(stringsProvider);
    final theme = Theme.of(context);
    final muted = theme.textTheme.bodyMedium?.copyWith(color: theme.colorScheme.onSurfaceVariant);
    Widget busy(String label) => _working
        ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2.4))
        : Text(label);
    InputDecoration secret(String label) => InputDecoration(
      labelText: label,
      border: const OutlineInputBorder(),
      prefixIcon: const Icon(Icons.lock_outline),
      suffixIcon: IconButton(
        tooltip: s.t(_hidden ? 'auth.form.showPassword' : 'auth.form.hidePassword'),
        icon: Icon(_hidden ? Icons.visibility_outlined : Icons.visibility_off_outlined),
        onPressed: () => setState(() => _hidden = !_hidden),
      ),
    );
    final children = switch (_stage) {
      _Stage.email => [
        Text(s.t('reset.emailBody'), style: muted),
        const SizedBox(height: 16),
        TextField(
          key: const ValueKey('reset-email'),
          controller: _email,
          enabled: !_working,
          keyboardType: TextInputType.emailAddress,
          autocorrect: false,
          enableSuggestions: false,
          textDirection: TextDirection.ltr,
          autofillHints: const [AutofillHints.email],
          decoration: InputDecoration(
            labelText: s.t('auth.form.email'),
            prefixIcon: const Icon(Icons.mail_outline),
            border: const OutlineInputBorder(),
          ),
          onSubmitted: (_) => _sendCode(),
        ),
        const SizedBox(height: 16),
        FilledButton(onPressed: _working ? null : _sendCode, child: busy(s.t('reset.sendCode'))),
      ],
      _Stage.setup => [
        Text(s.t('reset.setupBody'), style: muted),
        const SizedBox(height: 16),
        TextField(
          key: const ValueKey('setup-organization'),
          controller: _givenOrganization,
          enabled: !_working,
          keyboardType: TextInputType.url,
          autocorrect: false,
          enableSuggestions: false,
          textDirection: TextDirection.ltr,
          decoration: InputDecoration(
            labelText: s.t('auth.form.organization'),
            prefixIcon: const Icon(Icons.apartment_outlined),
            border: const OutlineInputBorder(),
          ),
        ),
        const SizedBox(height: 12),
        TextField(
          key: const ValueKey('setup-number'),
          controller: _number,
          enabled: !_working,
          autocorrect: false,
          enableSuggestions: false,
          textDirection: TextDirection.ltr,
          inputFormatters: [LengthLimitingTextInputFormatter(64)],
          decoration: InputDecoration(
            labelText: s.t('auth.form.employeeNumber'),
            prefixIcon: const Icon(Icons.badge_outlined),
            border: const OutlineInputBorder(),
          ),
        ),
        const SizedBox(height: 12),
        TextField(
          key: const ValueKey('setup-code'),
          controller: _code,
          enabled: !_working,
          textAlign: TextAlign.center,
          textDirection: TextDirection.ltr,
          keyboardType: TextInputType.number,
          inputFormatters: [
            FilteringTextInputFormatter.digitsOnly,
            LengthLimitingTextInputFormatter(8),
          ],
          decoration: InputDecoration(
            labelText: s.t('reset.setupCode'),
            border: const OutlineInputBorder(),
          ),
          onSubmitted: (_) => _checkSetupCode(),
        ),
        const SizedBox(height: 16),
        FilledButton(
          onPressed: _working ? null : _checkSetupCode,
          child: busy(s.t('auth.form.verify')),
        ),
      ],
      _Stage.code => [
        Text(s.f('reset.codeBody', {'email': _email.text.trim()}), style: muted),
        const SizedBox(height: 16),
        TextField(
          key: const ValueKey('reset-code'),
          controller: _code,
          autofocus: true,
          enabled: !_working,
          textAlign: TextAlign.center,
          textDirection: TextDirection.ltr,
          keyboardType: TextInputType.number,
          autofillHints: const [AutofillHints.oneTimeCode],
          inputFormatters: [
            FilteringTextInputFormatter.digitsOnly,
            LengthLimitingTextInputFormatter(8),
          ],
          decoration: InputDecoration(
            labelText: s.t('reset.code'),
            border: const OutlineInputBorder(),
          ),
          onChanged: (value) {
            if (value.length == 8) _checkCode();
          },
          onSubmitted: (_) => _checkCode(),
        ),
        const SizedBox(height: 16),
        FilledButton(onPressed: _working ? null : _checkCode, child: busy(s.t('auth.form.verify'))),
        TextButton(onPressed: _working ? null : _sendCode, child: Text(s.t('reset.sendAnother'))),
      ],
      _Stage.password => [
        Text(s.t('reset.newBody'), style: muted),
        const SizedBox(height: 16),
        TextField(
          key: const ValueKey('reset-new'),
          controller: _password,
          enabled: !_working,
          obscureText: _hidden,
          autocorrect: false,
          enableSuggestions: false,
          textDirection: TextDirection.ltr,
          autofillHints: const [AutofillHints.newPassword],
          decoration: secret(s.t('auth.newPassword')),
        ),
        const SizedBox(height: 12),
        TextField(
          key: const ValueKey('reset-repeat'),
          controller: _repeat,
          enabled: !_working,
          obscureText: _hidden,
          autocorrect: false,
          enableSuggestions: false,
          textDirection: TextDirection.ltr,
          decoration: secret(s.t('reset.repeat')),
          onSubmitted: (_) => _save(),
        ),
        const SizedBox(height: 16),
        FilledButton(onPressed: _working ? null : _save, child: busy(s.t('reset.save'))),
      ],
      _Stage.done => [
        Icon(Icons.check_circle_outline, size: 40, color: theme.colorScheme.primary),
        const SizedBox(height: 12),
        Text(s.t('reset.done'), textAlign: TextAlign.center),
        const SizedBox(height: 16),
        FilledButton(
          onPressed: () => Navigator.of(context).pop(),
          child: Text(s.t('reset.backToSignIn')),
        ),
      ],
    };
    return Scaffold(
      appBar: AppBar(title: Text(s.t(widget.forSetupCode ? 'reset.setupTitle' : 'reset.title'))),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.all(20),
          children: [
            ...children,
            if (_error != null) ...[
              const SizedBox(height: 12),
              Semantics(
                liveRegion: true,
                child: Text(_error!, style: TextStyle(color: theme.colorScheme.error)),
              ),
            ],
          ],
        ),
      ),
    );
  }
}
