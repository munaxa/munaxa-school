import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../core/security/app_lock.dart';
import '../../data/auth/identity_form.dart';
import '../../l10n/strings.dart';
import '../auth/login_screen.dart' show outcomeText;
import '../auth/staff_sign_in_controller.dart';

enum _View { signIn, code, organization, status, setup, codes }

/// Two-step verification for the staff apps, on the app's own screen (Identity ADR-0014): the
/// person turns it on or off themselves, and gets new recovery codes.
///
/// School keeps only its own session, so this screen signs in to Munaxa Identity for itself first,
/// with the password (and the code, when two-step is on). That fresh sign-in is what Identity asks
/// for before a change. Its tokens stay in this screen's memory and are revoked when it closes; the
/// authenticator secret and recovery codes are shown once and kept nowhere.
class TwoStepScreen extends ConsumerStatefulWidget {
  const TwoStepScreen({super.key});

  @override
  ConsumerState<TwoStepScreen> createState() => _TwoStepScreenState();
}

class _TwoStepScreenState extends ConsumerState<TwoStepScreen> {
  final _email = TextEditingController();
  final _password = TextEditingController();
  final _code = TextEditingController();
  _View _view = _View.signIn;
  IdentityTokens? _tokens;
  String? _challenge;
  String? _choice;
  List<OrganizationOption> _organizations = const [];
  AccountAnswer? _status;
  bool _working = false;
  bool _hidden = true;
  String? _error;
  String? _secret;
  String? _uri;
  List<String> _codes = const [];
  IdentityForm? _form;
  bool _lockOn = false;

  @override
  void initState() {
    super.initState();
    _form = ref.read(identityFormProvider);
    // The authenticator secret and recovery codes stay out of screenshots and the recent-apps
    // preview while this screen is open, whatever the app lock says.
    _lockOn = ref.read(appLockProvider).enabled;
    unawaited(SecureScreen.set(true));
  }

  @override
  void dispose() {
    final tokens = _tokens;
    final form = _form;
    if (tokens != null && form != null) unawaited(form.revoke(tokens));
    unawaited(SecureScreen.set(_lockOn));
    _email.dispose();
    _password.dispose();
    _code.dispose();
    super.dispose();
  }

  AppStrings get _s => ref.read(stringsProvider);

  bool get _enabled => _status?.flag('enabled') ?? false;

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

  void _fail(String code, {int? retryAfterSeconds}) {
    HapticFeedback.heavyImpact();
    setState(() => _error = outcomeText(_s, code, retryAfterSeconds: retryAfterSeconds));
  }

  /// One step of the sign-in on this screen: tokens, or the code, or which organisation.
  Future<void> _step(Future<FormAnswer> Function(IdentityForm form) call) => _busy((form) async {
    final answer = await call(form);
    final tokens = answer.tokens;
    if (!mounted) {
      // Closed while signing in: the session it just made is not left alive.
      if (tokens != null) unawaited(form.revoke(tokens));
      return;
    }
    _password.clear();
    _code.clear();
    if (tokens != null) {
      _dropSession();
      _tokens = tokens;
      await _load(form);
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
      if (answer.error == 'expired' || answer.error == 'locked') _view = _View.signIn;
      _fail(answer.error ?? 'failed', retryAfterSeconds: answer.retryAfterSeconds);
    }
  });

  Future<void> _load(IdentityForm form, {String? notice}) async {
    final token = _tokens?.accessToken;
    if (token == null) return;
    final answer = await form.twoStepStatus(token);
    if (!mounted) return;
    if (!answer.ok) _dropSession();
    setState(() {
      _status = answer;
      _view = answer.ok ? _View.status : _View.signIn;
      _codes = const [];
      _secret = null;
      _uri = null;
    });
    if (!answer.ok) _fail(answer.error ?? 'failed');
    if (notice != null && mounted) {
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(notice)));
    }
  }

  /// A change refused because the sign-in on this screen is no longer recent: sign in again.
  void _refused(AccountAnswer answer) {
    if (answer.error == 'confirm_required' || answer.error == 'invalid_token') {
      _dropSession();
      setState(() => _view = _View.signIn);
    }
    _fail(answer.error ?? 'failed', retryAfterSeconds: answer.retryAfterSeconds);
  }

  void _dropSession() {
    final tokens = _tokens;
    final form = _form;
    _tokens = null;
    if (tokens != null && form != null) unawaited(form.revoke(tokens));
  }

  Future<void> _turnOn() => _busy((form) async {
    final answer = await form.startTwoStep(_tokens!.accessToken);
    if (!mounted) return;
    final secret = answer.text('secret');
    if (!answer.ok || secret == null) return _refused(answer);
    setState(() {
      _secret = secret;
      _uri = answer.text('uri');
      _view = _View.setup;
    });
  });

  Future<void> _confirmSetup() async {
    final code = _code.text.trim();
    if (code.length != 6) return;
    await _busy((form) async {
      final answer = await form.confirmTwoStep(_tokens!.accessToken, code);
      if (!mounted) return;
      _code.clear();
      if (answer.ok) {
        setState(() {
          _secret = null;
          _uri = null;
          _codes = answer.texts('recovery_codes');
          _view = _View.codes;
        });
      } else if (answer.error == 'invalid_code') {
        _fail('invalid_code');
      } else {
        _refused(answer);
      }
    });
  }

  Future<void> _turnOff() async {
    final yes = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        content: Text(_s.t('twoStep.turnOffQuestion')),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(context, false),
            child: Text(_s.t('common.cancel')),
          ),
          TextButton(
            onPressed: () => Navigator.pop(context, true),
            child: Text(_s.t('twoStep.turnOffConfirm')),
          ),
        ],
      ),
    );
    if (yes != true || !mounted) return;
    await _busy((form) async {
      final answer = await form.turnOffTwoStep(_tokens!.accessToken);
      if (!mounted) return;
      if (answer.ok) {
        await _load(form, notice: _s.t('twoStep.nowOff'));
      } else {
        _refused(answer);
      }
    });
  }

  Future<void> _newCodes() => _busy((form) async {
    final answer = await form.newRecoveryCodes(_tokens!.accessToken);
    if (!mounted) return;
    if (!answer.ok) return _refused(answer);
    setState(() {
      _codes = answer.texts('recovery_codes');
      _view = _View.codes;
    });
  });

  /// Copies a secret, and takes it off the clipboard a minute later if it is still there.
  Future<void> _copy(String text) async {
    await Clipboard.setData(ClipboardData(text: text));
    unawaited(
      Future<void>.delayed(const Duration(seconds: 60), () async {
        final now = await Clipboard.getData(Clipboard.kTextPlain);
        if (now?.text == text) await Clipboard.setData(const ClipboardData(text: ''));
      }),
    );
    if (mounted) {
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(_s.t('twoStep.copied'))));
    }
  }

  @override
  Widget build(BuildContext context) {
    final s = ref.watch(stringsProvider);
    final theme = Theme.of(context);
    final muted = theme.textTheme.bodyMedium?.copyWith(color: theme.colorScheme.onSurfaceVariant);
    final children = switch (_view) {
      _View.signIn => _signIn(s, muted),
      _View.code => _codeStep(s, muted),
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
      _View.status => _statusView(s, theme),
      _View.setup => _setupView(s, muted, theme),
      _View.codes => _codesView(s, muted),
    };
    return Scaffold(
      appBar: AppBar(title: Text(s.t('twoStep.title'))),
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

  List<Widget> _signIn(AppStrings s, TextStyle? muted) => [
    Text(s.t('twoStep.signInBody'), style: muted),
    const SizedBox(height: 16),
    TextField(
      key: const ValueKey('two-step-email'),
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
      key: const ValueKey('two-step-password'),
      controller: _password,
      enabled: !_working,
      obscureText: _hidden,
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
      onSubmitted: (_) => _signInNow(),
    ),
    const SizedBox(height: 16),
    FilledButton(onPressed: _working ? null : _signInNow, child: Text(s.t('common.continue'))),
    const SizedBox(height: 12),
    Text(s.t('twoStep.companyAccount'), style: muted),
  ];

  void _signInNow() {
    final email = _email.text.trim();
    final password = _password.text;
    if (email.isEmpty || password.isEmpty) {
      setState(() => _error = _s.t('auth.form.fillBoth'));
      return;
    }
    unawaited(_step((form) => form.password(email, password)));
  }

  List<Widget> _codeStep(AppStrings s, TextStyle? muted) => [
    Text(s.t('auth.form.twoStepBody'), style: muted),
    const SizedBox(height: 16),
    TextField(
      key: const ValueKey('two-step-code'),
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
  ];

  void _sendCode() {
    final code = _code.text.trim();
    final challenge = _challenge;
    if (code.length != 6 || challenge == null) return;
    unawaited(_step((form) => form.twoStep(challenge, code: code)));
  }

  List<Widget> _statusView(AppStrings s, ThemeData theme) {
    final status = _status!;
    final left = status.number('recovery_codes_left');
    final required = status.flag('required');
    return [
      Row(
        children: [
          Expanded(child: Text(s.t('twoStep.title'), style: theme.textTheme.titleMedium)),
          Text(
            s.t(_enabled ? 'twoStep.on' : 'twoStep.off'),
            style: theme.textTheme.titleMedium?.copyWith(
              color: _enabled ? theme.colorScheme.primary : theme.colorScheme.onSurfaceVariant,
            ),
          ),
        ],
      ),
      const SizedBox(height: 8),
      Text(s.t('twoStep.intro')),
      if (_enabled && left != null) ...[
        const SizedBox(height: 8),
        Text(s.f('twoStep.codesLeft', {'n': '$left'})),
      ],
      if (_enabled && required) ...[const SizedBox(height: 8), Text(s.t('twoStep.required'))],
      const SizedBox(height: 16),
      if (!_enabled)
        FilledButton(onPressed: _working ? null : _turnOn, child: Text(s.t('twoStep.turnOn'))),
      if (_enabled) ...[
        OutlinedButton(
          onPressed: _working ? null : _newCodes,
          child: Text(s.t('twoStep.newCodes')),
        ),
        if (!required) ...[
          const SizedBox(height: 8),
          OutlinedButton(
            onPressed: _working ? null : _turnOff,
            style: OutlinedButton.styleFrom(foregroundColor: theme.colorScheme.error),
            child: Text(s.t('twoStep.turnOff')),
          ),
        ],
      ],
    ];
  }

  List<Widget> _setupView(AppStrings s, TextStyle? muted, ThemeData theme) {
    final secret = _secret ?? '';
    final uri = _uri;
    return [
      Text(s.t('twoStep.setupBody'), style: muted),
      const SizedBox(height: 12),
      if (uri != null)
        FilledButton.icon(
          onPressed: () => launchUrl(Uri.parse(uri), mode: LaunchMode.externalApplication),
          icon: const Icon(Icons.open_in_new, size: 18),
          label: Text(s.t('twoStep.openApp')),
        ),
      const SizedBox(height: 12),
      SelectableText(
        _grouped(secret),
        textAlign: TextAlign.center,
        textDirection: TextDirection.ltr,
        style: theme.textTheme.titleMedium?.copyWith(letterSpacing: 2),
      ),
      TextButton.icon(
        onPressed: () => _copy(secret),
        icon: const Icon(Icons.copy, size: 18),
        label: Text(s.t('twoStep.copyKey')),
      ),
      const SizedBox(height: 8),
      TextField(
        key: const ValueKey('two-step-setup-code'),
        controller: _code,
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
        onSubmitted: (_) => _confirmSetup(),
      ),
      const SizedBox(height: 12),
      FilledButton(
        onPressed: _working ? null : _confirmSetup,
        child: Text(s.t('auth.form.verify')),
      ),
    ];
  }

  List<Widget> _codesView(AppStrings s, TextStyle? muted) => [
    Text(s.t('twoStep.codesTitle'), style: Theme.of(context).textTheme.titleMedium),
    const SizedBox(height: 8),
    Text(s.t('twoStep.codesBody'), style: muted),
    const SizedBox(height: 12),
    for (final code in _codes)
      SelectableText(code, textAlign: TextAlign.center, textDirection: TextDirection.ltr),
    const SizedBox(height: 12),
    OutlinedButton.icon(
      onPressed: () => _copy(_codes.join('\n')),
      icon: const Icon(Icons.copy, size: 18),
      label: Text(s.t('twoStep.copyCodes')),
    ),
    const SizedBox(height: 8),
    FilledButton(
      onPressed: () {
        final form = _form;
        if (form != null) unawaited(_load(form, notice: _enabled ? null : _s.t('twoStep.nowOn')));
      },
      child: Text(s.t('twoStep.done')),
    ),
  ];

  static String _grouped(String secret) {
    final buffer = StringBuffer();
    for (var i = 0; i < secret.length; i++) {
      if (i > 0 && i % 4 == 0) buffer.write(' ');
      buffer.write(secret[i]);
    }
    return buffer.toString();
  }
}
