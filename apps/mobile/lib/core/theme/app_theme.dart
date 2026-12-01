import 'package:flutter/material.dart';

import 'school_palette.g.dart';

/// The Munaxa School colour schemes.
///
/// Every colour comes from the shared platform palette (`@munaxa/platform/palettes/school.json`),
/// generated into `school_palette.g.dart` by `scripts/sync-brand.mjs`; none is written here.
abstract class AppTheme {
  static ThemeData get dark {
    final scheme = ColorScheme.fromSeed(
      seedColor: SchoolBrand.brand,
      brightness: Brightness.dark,
    ).copyWith(
      primary: SchoolDark.primary,
      onPrimary: SchoolDark.primaryForeground,
      secondary: SchoolDark.primaryStrong,
      onSecondary: SchoolDark.primaryForeground,
      surface: SchoolDark.card,
      onSurface: SchoolDark.cardForeground,
      onSurfaceVariant: SchoolDark.mutedForeground,
      error: SchoolDark.destructiveStrong,
      outline: SchoolDark.mutedForeground,
    );
    return ThemeData(
      useMaterial3: true,
      colorScheme: scheme,
      scaffoldBackgroundColor: SchoolDark.background,
    );
  }

  static ThemeData get light {
    final scheme = ColorScheme.fromSeed(
      seedColor: SchoolBrand.brand,
      brightness: Brightness.light,
    ).copyWith(
      primary: SchoolLight.primary,
      onPrimary: SchoolLight.primaryForeground,
      secondary: SchoolBrand.shade600,
      onSecondary: SchoolLight.primaryForeground,
      primaryContainer: SchoolLight.accent,
      onPrimaryContainer: SchoolLight.accentForeground,
      surface: SchoolLight.card,
      onSurface: SchoolLight.cardForeground,
      onSurfaceVariant: SchoolLight.mutedForeground,
      error: SchoolLight.destructiveStrong,
      outline: SchoolLight.mutedForeground,
      outlineVariant: SchoolLight.border,
    );
    return ThemeData(
      useMaterial3: true,
      colorScheme: scheme,
      scaffoldBackgroundColor: SchoolLight.background,
    );
  }
}
