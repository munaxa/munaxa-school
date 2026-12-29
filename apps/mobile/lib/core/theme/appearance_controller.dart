import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';

import '../config/flavor.dart';

/// Light, dark, or as the phone is set (You > Appearance, as in the Work app), kept across launches.
/// Until the person picks, the Student and Parent apps follow the phone and the Teacher and Driver
/// apps stay dark, as before.
class AppearanceController extends Notifier<ThemeMode> {
  static const _key = 'munaxa.appearance';
  static const FlutterSecureStorage _storage = FlutterSecureStorage();

  static ThemeMode get _default => switch (AppConfig.maybeFlavor) {
    Flavor.teacher || Flavor.driver => ThemeMode.dark,
    _ => ThemeMode.system,
  };

  @override
  ThemeMode build() {
    _restore();
    return _default;
  }

  Future<void> _restore() async {
    try {
      final saved = await _storage.read(key: _key);
      final mode = _parse(saved);
      if (mode != null) state = mode;
    } catch (_) {
      // Nothing saved (or no storage in tests): keep the default.
    }
  }

  Future<void> set(ThemeMode mode) async {
    state = mode;
    try {
      await _storage.write(key: _key, value: mode.name);
    } catch (_) {
      // Best effort.
    }
  }

  static ThemeMode? _parse(String? value) => switch (value) {
    'light' => ThemeMode.light,
    'dark' => ThemeMode.dark,
    'system' => ThemeMode.system,
    _ => null,
  };
}

final appearanceProvider = NotifierProvider<AppearanceController, ThemeMode>(
  AppearanceController.new,
);
