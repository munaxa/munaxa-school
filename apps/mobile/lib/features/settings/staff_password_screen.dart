import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../data/auth/identity_form.dart';
import '../../l10n/strings.dart';
import '../auth/login_screen.dart' show outcomeText;
import '../auth/staff_sign_in_controller.dart';

enum _View { form, code, organization }

/// You > Change password, for the Teacher and Driver apps: the Munaxa password (Identity
/// `account/password`), on the app's own screen.
///
/// School keeps only its own session, so, like [TwoStepScreen], this screen signs in to Munaxa
/// Identity for itself with the current password (and the two-step code when it is on), changes the
/// password, and ends that sign-in. School's session on this phone stays; the person's other Munaxa
/// sign-ins end, as Identity does on every password change.
class StaffPasswordScreen extends ConsumerStatefulWidget {
  const StaffPasswordScreen({super.key});

  @override
  ConsumerState<StaffPasswordScreen> createState() => _StaffPasswordScreenState();
}

class _StaffPasswordScreenState extends ConsumerState<StaffPasswordScreen> {
  final _email = TextEditingController();
  final _current = TextEditingController();
  final _next = TextEditingController();
  final _again = TextEditingController();
  final _code = TextEditingController();
  _View _view = _View.form;
  String? _challenge;
  String? _choice;
  List<OrganizationOption> _organizations = const [];
  bool _hidden = true;
  bool _working = false;
  String? _error;
  IdentityForm? _form;

  @override
  void initState() {
    super.initState();
    _form = ref.read(identityFormProvider);
  }

  @override
  void dispose() {
    _email.dispose();
    _current.dispose();
    _next.dispose();
    _again.dispose();
    _code.dispose();
    super.dispose();
  }

  AppStrings get _s => ref.read(stringsProvider);

  void _fail(String code, {int? retryAfterSeconds}) {
    HapticFeedback.heavyImpact();
    setState(() => _error = outcomeText(_s, code, retryAfterSeconds: retryAfterSeconds));
  }

  Future<void> _busy(Future<void> Function(IdentityForm form) work) async {
    final form = _form;
    if (form == null || _working) return;
    setState(() {
      _working = true;
      _error = null;
    });
    try {
      await work(form);
    } finally {
      if (mounted) setState(() => _working = false);
    }
  }

  void _start() {
    final email = _email.text.trim();
    final current = _current.text;
    final next = _next.text;
    if (email.isEmpty || current.isEmpty || next.isEmpty) {
      setState(() => _error = _s.t('you.password.fillAll'));
      return;
    }
    if (next != _again.text) {
      setState(() => _error = _s.t('you.password.mismatch'));
      return;
    }
    if (next == current) {
      setState(() => _error = _s.t('you.password.same'));
      return;
    }
    unawaited(_step((form) => form.password(email, current)));
  }

  /// One step of the sign-in: tokens (then the change), the code, or which organisation.
  Future<void> _step(Future<FormAnswer> Function(IdentityForm form) call) => _busy((form) async {
    final answer = await call(form);
    final tokens = answer.tokens;
    if (!mounted) {
      if (tokens != null) unawaited(form.revoke(tokens));
      return;
    }
    _code.clear();
    if (tokens != null) {
      await _change(form, tokens);
    } else if (answer.challenge != null) {
      setState(() {
        _challenge = answer.challenge;
        _view = _View.code;
      });
    } else if (answer.choice != null) {
      setState(() {
        _choice = answer.choice;
        _organizations = answer.organizations;
        _view = _View.organization;
      });
    } else {
      if (answer.error == 'expired' || answer.error == 'locked') _view = _View.form;
      _fail(answer.error ?? 'failed', retryAfterSeconds: answer.retryAfterSeconds);
    }
  });

  Future<void> _change(IdentityForm form, IdentityTokens tokens) async {
    try {
      final answer = await form.changePassword(
        tokens.accessToken,
        currentPassword: _current.text,
        newPassword: _next.text,
      );
      if (!mounted) return;
      if (answer.ok) {
        final messenger = ScaffoldMessenger.maybeOf(context);
        messenger?.showSnackBar(SnackBar(content: Text(_s.t('you.password.changedMunaxa'))));
        Navigator.of(context).pop();
        return;
      }
      setState(() => _view = _View.form);
      _fail(answer.error ?? 'failed', retryAfterSeconds: answer.retryAfterSeconds);
    } finally {
      // The sign-in made here is not left alive (a successful change has ended it already).
      unawaited(form.revoke(tokens));
    }
  }

  void _sendCode() {
    final code = _code.text.trim();
    final challenge = _challenge;
    if (code.length != 6 || challenge == null) return;
    unawaited(_step((form) => form.twoStep(challenge, code: code)));
  }

  @override
  Widget build(BuildContext context) {
    final s = ref.watch(stringsProvider);
    final theme = Theme.of(context);
    final muted = theme.textTheme.bodyMedium?.copyWith(color: theme.colorScheme.onSurfaceVariant);
    InputDecoration secret(String label) => InputDecoration(
      labelText: label,
      border: const OutlineInputBorder(),
      suffixIcon: IconButton(
        tooltip: s.t(_hidden ? 'auth.form.showPassword' : 'auth.form.hidePassword'),
        icon: Icon(_hidden ? Icons.visibility_outlined : Icons.visibility_off_outlined),
        onPressed: () => setState(() => _hidden = !_hidden),
      ),
    );
    final children = switch (_view) {
      _View.form => [
        Text(s.t('you.password.staffBody'), style: muted),
        const SizedBox(height: 16),
        TextField(
          key: const ValueKey('staff-password-email'),
          controller: _email,
          enabled: !_working,
          keyboardType: TextInputType.emailAddress,
          autocorrect: false,
          enableSuggestions: false,
          textDirection: TextDirection.ltr,
          autofillHints: const [AutofillHints.email, AutofillHints.username],
          decoration: InputDecoration(
            labelText: s.t('auth.form.email'),
            prefixIcon: const Icon(Icons.mail_outline),
            border: const OutlineInputBorder(),
          ),
        ),
        const SizedBox(height: 12),
        TextField(
          key: const ValueKey('staff-password-current'),
          controller: _current,
          enabled: !_working,
          obscureText: _hidden,
          autocorrect: false,
          enableSuggestions: false,
          textDirection: TextDirection.ltr,
          autofillHints: const [AutofillHints.password],
          decoration: secret(s.t('you.password.current')),
        ),
        const SizedBox(height: 12),
        TextField(
          key: const ValueKey('staff-password-new'),
          controller: _next,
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
          key: const ValueKey('staff-password-again'),
          controller: _again,
          enabled: !_working,
          obscureText: _hidden,
          autocorrect: false,
          enableSuggestions: false,
          textDirection: TextDirection.ltr,
          decoration: secret(s.t('you.password.again')),
          onSubmitted: (_) => _start(),
        ),
        const SizedBox(height: 16),
        FilledButton(
          key: const ValueKey('staff-password-save'),
          onPressed: _working ? null : _start,
          style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(50)),
          child: Text(s.t('auth.savePassword')),
        ),
      ],
      _View.code => [
        Text(s.t('auth.form.twoStepBody'), style: muted),
        const SizedBox(height: 16),
        TextField(
          key: const ValueKey('staff-password-code'),
          controller: _code,
          autofocus: true,
          enabled: !_working,
          textAlign: TextAlign.center,
          textDirection: TextDirection.ltr,
          keyboardType: TextInputType.number,
          autofillHints: const [AutofillHints.oneTimeCode],
          inputFormatters: [
            FilteringTextInputFormatter.digitsOnly,
            LengthLimitingTextInputFormatter(6),
          ],
          decoration: InputDecoration(
            labelText: s.t('auth.form.code'),
            border: const OutlineInputBorder(),
          ),
          onSubmitted: (_) => _sendCode(),
        ),
        const SizedBox(height: 16),
        FilledButton(onPressed: _working ? null : _sendCode, child: Text(s.t('auth.form.verify'))),
      ],
      _View.organization => [
        Text(s.t('auth.form.chooseBody'), style: muted),
        const SizedBox(height: 12),
        for (final option in _organizations)
          ListTile(
            title: Text(option.name),
            trailing: const Icon(Icons.chevron_right),
            onTap: _working ? null : () => _step((form) => form.organization(_choice!, option.key)),
          ),
      ],
    };
    return Scaffold(
      appBar: AppBar(title: Text(s.t('you.changePassword'))),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.all(20),
          children: [
            ...children,
            if (_working) ...[const SizedBox(height: 12), const LinearProgressIndicator()],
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
