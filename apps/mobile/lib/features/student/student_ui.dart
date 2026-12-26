import 'package:flutter/material.dart';

import '../../core/theme/tokens.dart';
import '../communication/messages_screen.dart';
import '../settings/app_lock_widgets.dart';
import '../settings/locale_toggle.dart';

/// Shared look of the Student app's tabs: a large title with the messages bell, the language
/// switch and the account menu on its line, grouped panels, and the warm accent.

/// The warm accent of the platform school palette (`accent-warm`).
abstract final class StudentWarm {
  static const light = Color(0xFFE29020); // accent-warm, light scheme
  static const dark = Color(0xFFFFBB71); // accent-warm, dark scheme
  static const ink = Color(0xFF8A5A00); // text on the warm accent in light mode

  static Color of(BuildContext context) =>
      Theme.of(context).brightness == Brightness.dark ? dark : light;

  /// Text in the warm colour, readable on the page in either mode.
  static Color text(BuildContext context) =>
      Theme.of(context).brightness == Brightness.dark ? dark : ink;
}

/// The brand colour for text and outlines, readable in light and dark mode.
Color studentAccent(BuildContext context) {
  final colors = Theme.of(context).colorScheme;
  return Theme.of(context).brightness == Brightness.dark ? colors.primaryFixedDim : colors.primary;
}

/// Panel and tile fill: the page surface in light mode, one step up in dark mode.
Color studentPanelColor(BuildContext context) {
  final colors = Theme.of(context).colorScheme;
  return Theme.of(context).brightness == Brightness.dark ? colors.surfaceContainerHigh : colors.surface;
}

/// The top of a tab: a small line (date, count) over a large title, and the three buttons.
class StudentPageHeader extends StatelessWidget {
  const StudentPageHeader({super.key, required this.title, this.eyebrow});

  final String title;
  final String? eyebrow;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final small = eyebrow;
    return Padding(
      padding: const EdgeInsetsDirectional.fromSTEB(AppSpace.screen, AppSpace.sm, AppSpace.sm, 0),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                if (small != null) ...[
                  Text(
                    small,
                    style: theme.textTheme.labelLarge?.copyWith(color: theme.colorScheme.onSurfaceVariant),
                  ),
                  const SizedBox(height: AppSpace.xxs),
                ] else
                  // Same height as an eyebrow line, so every tab's title sits at one height.
                  const SizedBox(height: 22),
                Semantics(
                  header: true,
                  child: Text(
                    title,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: theme.textTheme.headlineLarge?.copyWith(fontWeight: FontWeight.w700),
                  ),
                ),
              ],
            ),
          ),
          const MessagesBellButton(),
          const LocaleToggleButton(),
          const AccountMenuButton(),
        ],
      ),
    );
  }
}

/// A section title with an optional text button at its end.
class StudentSectionTitle extends StatelessWidget {
  const StudentSectionTitle({super.key, required this.title, this.action, this.onAction});

  final String title;
  final String? action;
  final VoidCallback? onAction;

  @override
  Widget build(BuildContext context) {
    final label = action;
    return Padding(
      padding: const EdgeInsetsDirectional.fromSTEB(AppSpace.screen, AppSpace.xl, AppSpace.sm, AppSpace.xs),
      child: Row(
        children: [
          Expanded(
            child: Semantics(
              header: true,
              child: Text(
                title,
                style: Theme.of(context).textTheme.titleLarge?.copyWith(fontWeight: FontWeight.w700),
              ),
            ),
          ),
          if (label != null)
            TextButton(onPressed: onAction, child: Text(label))
          else
            const SizedBox(height: 40),
        ],
      ),
    );
  }
}

/// A grouped panel: the panel colour, a hairline edge and a large radius.
class StudentPanel extends StatelessWidget {
  const StudentPanel({super.key, required this.child});

  final Widget child;

  @override
  Widget build(BuildContext context) {
    final colors = Theme.of(context).colorScheme;
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: AppSpace.lg),
      child: Material(
        color: studentPanelColor(context),
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(AppRadius.lg),
          side: BorderSide(color: colors.outlineVariant),
        ),
        clipBehavior: Clip.antiAlias,
        child: child,
      ),
    );
  }
}

/// Rows in a panel with hairlines between them that start at the text.
class StudentPanelRows extends StatelessWidget {
  const StudentPanelRows({super.key, required this.children, this.indent = 54});

  final List<Widget> children;
  final double indent;

  @override
  Widget build(BuildContext context) {
    return StudentPanel(
      child: Column(
        children: [
          for (var i = 0; i < children.length; i++) ...[
            if (i > 0) Divider(height: 1, indent: indent),
            children[i],
          ],
        ],
      ),
    );
  }
}

/// A small rounded square with a letter or number, like the label on an exercise book.
class StudentBadge extends StatelessWidget {
  const StudentBadge({super.key, required this.text, this.filled = false});

  final String text;
  final bool filled;

  @override
  Widget build(BuildContext context) {
    final accent = studentAccent(context);
    final colors = Theme.of(context).colorScheme;
    return Container(
      width: 28,
      height: 28,
      alignment: Alignment.center,
      decoration: BoxDecoration(
        color: filled ? accent : null,
        border: Border.all(color: accent, width: 2),
        borderRadius: BorderRadius.circular(AppRadius.sm),
      ),
      child: Text(
        text,
        style: Theme.of(context).textTheme.labelMedium?.copyWith(
              fontWeight: FontWeight.w700,
              color: filled
                  ? (Theme.of(context).brightness == Brightness.dark ? colors.surface : colors.onPrimary)
                  : accent,
            ),
      ),
    );
  }
}

/// A capsule label: warm for what needs attention now, tonal otherwise.
class StudentChip extends StatelessWidget {
  const StudentChip({super.key, required this.label, this.urgent = false});

  final String label;
  final bool urgent;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final colors = theme.colorScheme;
    final dark = theme.brightness == Brightness.dark;
    return DecoratedBox(
      decoration: BoxDecoration(
        color: urgent ? StudentWarm.dark.withValues(alpha: dark ? 0.22 : 0.4) : colors.primaryContainer,
        borderRadius: BorderRadius.circular(999),
      ),
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: AppSpace.md, vertical: AppSpace.xs),
        child: Text(
          label,
          style: theme.textTheme.labelLarge?.copyWith(
            fontWeight: FontWeight.w700,
            color: urgent ? StudentWarm.text(context) : colors.onPrimaryContainer,
          ),
        ),
      ),
    );
  }
}

/// A quiet line of text for empty and error states inside a panel.
class StudentQuiet extends StatelessWidget {
  const StudentQuiet({super.key, required this.text, this.action, this.onAction});

  final String text;
  final String? action;
  final VoidCallback? onAction;

  @override
  Widget build(BuildContext context) {
    final label = action;
    return StudentPanel(
      child: Padding(
        padding: const EdgeInsets.all(AppSpace.lg),
        child: Row(
          children: [
            Expanded(
              child: Text(
                text,
                style: Theme.of(context)
                    .textTheme
                    .bodyLarge
                    ?.copyWith(color: Theme.of(context).colorScheme.onSurfaceVariant),
              ),
            ),
            if (label != null) TextButton(onPressed: onAction, child: Text(label)),
          ],
        ),
      ),
    );
  }
}

/// A timetable day as its three-letter key (SUN, MON, ...). The API sends the Prisma DayOfWeek
/// enum (SUN, MON, ...); a full name such as SUNDAY maps to the same key.
String studentDayKey(String day) {
  final up = day.trim().toUpperCase();
  return up.length > 3 ? up.substring(0, 3) : up;
}
