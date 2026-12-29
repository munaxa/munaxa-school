import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../l10n/strings.dart';
import '../auth/auth_controller.dart';
import '../auth/auth_providers.dart';

/// You > Change password, for the Parent and Student apps (School's own password): the current
/// one, the new one twice. School ends every session of the account when the password changes, so
/// the app then signs in again with the new one ([AuthController.passwordChanged]).
class FamilyPasswordScreen extends ConsumerStatefulWidget {
  const FamilyPasswordScreen({super.key});

  @override
  ConsumerState<FamilyPasswordScreen> createState() => _FamilyPasswordScreenState();
}

class _FamilyPasswordScreenState extends ConsumerState<FamilyPasswordScreen> {
  final _formKey = GlobalKey<FormState>();
  final _current = TextEditingController();
  final _next = TextEditingController();
  final _again = TextEditingController();
  bool _hidden = true;
  bool _saving = false;
  String? _error;

  /// School's rule (PASSWORD_PATTERN, at least 8): lower and upper case, a number and a symbol.
  static final _strong = RegExp(r'^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9]).{8,}$');

  @override
  void dispose() {
    _current.dispose();
    _next.dispose();
    _again.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    if (_saving || !_formKey.currentState!.validate()) return;
    final s = ref.read(stringsProvider);
    final messenger = ScaffoldMessenger.maybeOf(context);
    final navigator = Navigator.of(context);
    setState(() {
      _saving = true;
      _error = null;
    });
    try {
      await ref
          .read(authApiProvider)
          .changePassword(currentPassword: _current.text, newPassword: _next.text);
    } on DioException catch (e) {
      final status = e.response?.statusCode;
      if (!mounted) return;
      setState(() {
        _saving = false;
        _error = s.t(switch (status) {
          401 => 'you.password.wrongCurrent',
          400 => 'you.password.refused',
          429 => 'auth.form.error.slow_down',
          null => 'auth.form.error.offline',
          _ => 'auth.changePasswordFailed',
        });
      });
      return;
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _saving = false;
        _error = s.t('auth.changePasswordFailed');
      });
      return;
    }
    // Read before leaving the screen: once it is closed, ref can no longer be used.
    final auth = ref.read(authControllerProvider.notifier);
    final next = _next.text;
    messenger?.showSnackBar(SnackBar(content: Text(s.t('you.password.changed'))));
    navigator.pop();
    // School has ended every session of this account: sign in again with the new password.
    await auth.passwordChanged(next);
  }

  @override
  Widget build(BuildContext context) {
    final s = ref.watch(stringsProvider);
    final theme = Theme.of(context);
    InputDecoration field(String label) => InputDecoration(
      labelText: label,
      border: const OutlineInputBorder(),
      suffixIcon: IconButton(
        tooltip: s.t(_hidden ? 'auth.form.showPassword' : 'auth.form.hidePassword'),
        icon: Icon(_hidden ? Icons.visibility_outlined : Icons.visibility_off_outlined),
        onPressed: () => setState(() => _hidden = !_hidden),
      ),
    );
    return Scaffold(
      appBar: AppBar(title: Text(s.t('you.changePassword'))),
      body: SafeArea(
        child: Form(
          key: _formKey,
          child: ListView(
            padding: const EdgeInsets.all(20),
            children: [
              Text(
                s.t('you.password.familyBody'),
                style: theme.textTheme.bodyMedium?.copyWith(
                  color: theme.colorScheme.onSurfaceVariant,
                ),
              ),
              const SizedBox(height: 20),
              TextFormField(
                key: const ValueKey('family-password-current'),
                controller: _current,
                obscureText: _hidden,
                autocorrect: false,
                enableSuggestions: false,
                textDirection: TextDirection.ltr,
                autofillHints: const [AutofillHints.password],
                decoration: field(s.t('you.password.current')),
                validator: (v) =>
                    (v == null || v.isEmpty) ? s.t('auth.currentPasswordRequired') : null,
              ),
              const SizedBox(height: 12),
              TextFormField(
                key: const ValueKey('family-password-new'),
                controller: _next,
                obscureText: _hidden,
                autocorrect: false,
                enableSuggestions: false,
                textDirection: TextDirection.ltr,
                autofillHints: const [AutofillHints.newPassword],
                decoration: field(
                  s.t('auth.newPassword'),
                ).copyWith(helperText: s.t('you.password.rule'), helperMaxLines: 2),
                validator: (v) {
                  if (v == null || !_strong.hasMatch(v)) return s.t('you.password.rule');
                  if (v == _current.text) return s.t('you.password.same');
                  return null;
                },
              ),
              const SizedBox(height: 12),
              TextFormField(
                key: const ValueKey('family-password-again'),
                controller: _again,
                obscureText: _hidden,
                autocorrect: false,
                enableSuggestions: false,
                textDirection: TextDirection.ltr,
                decoration: field(s.t('you.password.again')),
                validator: (v) => v != _next.text ? s.t('you.password.mismatch') : null,
                onFieldSubmitted: (_) => _save(),
              ),
              if (_error != null) ...[
                const SizedBox(height: 12),
                Semantics(
                  liveRegion: true,
                  child: Text(_error!, style: TextStyle(color: theme.colorScheme.error)),
                ),
              ],
              const SizedBox(height: 24),
              FilledButton(
                key: const ValueKey('family-password-save'),
                onPressed: _saving ? null : _save,
                style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(50)),
                child: Text(_saving ? s.t('auth.saving') : s.t('auth.savePassword')),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
