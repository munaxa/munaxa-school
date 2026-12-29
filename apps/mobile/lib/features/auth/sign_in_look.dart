import 'package:flutter/material.dart';

import '../../core/theme/school_palette.dart';

/// The sign-in screen's look, the same as Munaxa Work's (owner, 29 Dec 2026: "unify all login
/// design with work login"): Sora headings and Inter text (IBM Plex Sans Arabic in Arabic), the
/// welcome in the app's colour, rounded filled fields with a light grey edge, a tall Sign in
/// button and light outlined buttons. Only the colour differs: School's abyssal teal from
/// @munaxa/platform (school_palette.dart), where Work has its burgundy.
@immutable
class SignInLook {
  const SignInLook({required this.dark, required this.arabic});

  final bool dark;
  final bool arabic;

  /// The page under the form, and the pale wash of the School colour at the top.
  Color get page => dark ? SchoolDark.card : SchoolLight.card;
  Color get tint => dark ? SchoolBrand.shade950 : SchoolBrand.shade50;

  /// The Sign in button. In the dark it stays a teal with white words, as Work's stays burgundy.
  Color get brand => dark ? SchoolBrand.shade600 : SchoolBrand.brand;

  /// Teal for words: the welcome and the links, lighter in the dark so it stays readable.
  Color get brandText => dark ? SchoolBrand.shade300 : SchoolBrand.brand;
  Color get ink => dark ? SchoolDark.foreground : SchoolLight.foreground;
  Color get muted => dark ? SchoolDark.mutedForeground : SchoolLight.mutedForeground;
  Color get border =>
      dark ? SchoolDark.mutedForeground.withValues(alpha: 0.45) : SchoolLight.border;

  TextStyle _style(String latin, double size, FontWeight weight, Color color, {double? height}) =>
      TextStyle(
        fontFamily: arabic ? 'IBMPlexSansArabic' : latin,
        fontSize: size,
        fontWeight: weight,
        // The Latin fonts are variable: the weight axis is set so every renderer agrees.
        fontVariations: arabic ? null : [FontVariation('wght', weight.value.toDouble())],
        color: color,
        height: height,
      );

  TextStyle title({Color? color}) =>
      _style('Sora', 24, arabic ? FontWeight.w700 : FontWeight.w600, color ?? ink, height: 1.25);
  TextStyle heading({Color? color}) =>
      _style('Sora', 17, arabic ? FontWeight.w700 : FontWeight.w600, color ?? ink, height: 1.3);
  TextStyle body({Color? color, FontWeight weight = FontWeight.w400}) =>
      _style('Inter', 15, weight, color ?? ink, height: 1.4);
  TextStyle small({Color? color, FontWeight weight = FontWeight.w400}) =>
      _style('Inter', 13, weight, color ?? muted, height: 1.4);
  TextStyle button({Color? color}) =>
      _style('Inter', 17, FontWeight.w600, color ?? Colors.white, height: 1.2);

  /// [base] with Work's fields, buttons and type, in School's colours.
  ThemeData theme(ThemeData base) {
    final radius12 = BorderRadius.circular(12);
    final text = base.textTheme.apply(
      fontFamily: arabic ? 'IBMPlexSansArabic' : 'Inter',
      bodyColor: ink,
      displayColor: ink,
    );
    return base.copyWith(
      colorScheme: base.colorScheme.copyWith(
        primary: brand,
        onPrimary: Colors.white,
        surface: page,
        onSurface: ink,
        onSurfaceVariant: muted,
      ),
      scaffoldBackgroundColor: page,
      textTheme: text.copyWith(
        titleLarge: heading(),
        bodyLarge: body(),
        bodyMedium: body(),
        bodySmall: small(),
        titleMedium: body(),
      ),
      iconTheme: base.iconTheme.copyWith(color: muted),
      dividerTheme: DividerThemeData(color: border),
      textButtonTheme: TextButtonThemeData(
        style: TextButton.styleFrom(
          foregroundColor: brandText,
          textStyle: body(weight: FontWeight.w500),
        ),
      ),
      filledButtonTheme: FilledButtonThemeData(
        style: FilledButton.styleFrom(
          backgroundColor: brand,
          foregroundColor: Colors.white,
          minimumSize: const Size.fromHeight(54),
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
          textStyle: button(),
        ),
      ),
      outlinedButtonTheme: OutlinedButtonThemeData(
        style: OutlinedButton.styleFrom(
          foregroundColor: ink,
          minimumSize: const Size.fromHeight(48),
          side: BorderSide(color: border),
          shape: RoundedRectangleBorder(borderRadius: radius12),
          textStyle: body(weight: FontWeight.w600),
        ),
      ),
      inputDecorationTheme: InputDecorationTheme(
        filled: true,
        fillColor: page,
        labelStyle: body(color: muted),
        floatingLabelStyle: body(color: brandText),
        helperStyle: small(),
        prefixIconColor: muted,
        suffixIconColor: muted,
        contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 14),
        border: OutlineInputBorder(
          borderRadius: radius12,
          borderSide: BorderSide(color: border),
        ),
        enabledBorder: OutlineInputBorder(
          borderRadius: radius12,
          borderSide: BorderSide(color: border),
        ),
        disabledBorder: OutlineInputBorder(
          borderRadius: radius12,
          borderSide: BorderSide(color: border.withValues(alpha: 0.6)),
        ),
        focusedBorder: OutlineInputBorder(
          borderRadius: radius12,
          borderSide: BorderSide(color: brand, width: 2),
        ),
      ),
    );
  }
}
