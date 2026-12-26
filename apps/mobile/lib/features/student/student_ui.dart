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
  return Theme.of(context).brightness == Brightness.dark
      ? colors.primaryFixedDim
      : colors.primary;
}

/// Panel and tile fill: white cells on the grey page in light mode, one step up in dark mode.
Color studentPanelColor(BuildContext context) {
  final colors = Theme.of(context).colorScheme;
  return Theme.of(context).brightness == Brightness.dark
      ? colors.surfaceContainerHigh
      : colors.surface;
}

/// The page behind grouped panels: system grouped grey in light mode, the surface in dark mode.
Color studentPageColor(BuildContext context) {
  final colors = Theme.of(context).colorScheme;
  return Theme.of(context).brightness == Brightness.dark
      ? colors.surface
      : const Color(0xFFF2F2F7);
}

/// The still teal top shared with the Parent app: brand teal fading darker, a soft light at the
/// top end, and a faint Munaxa M on the end side.
class StudentTealTop extends StatelessWidget {
  const StudentTealTop({super.key, required this.height});

  final double height;

  @override
  Widget build(BuildContext context) {
    final dark = Theme.of(context).brightness == Brightness.dark;
    return SizedBox(
      height: height,
      child: Stack(
        fit: StackFit.expand,
        children: [
          DecoratedBox(
            decoration: BoxDecoration(
              gradient: LinearGradient(
                begin: Alignment.topCenter,
                end: Alignment.bottomCenter,
                colors: dark
                    ? const [Color(0xFF03252B), Color(0xFF010D10)]
                    : const [Color(0xFF074650), Color(0xFF022A31)],
              ),
            ),
          ),
          DecoratedBox(
            decoration: BoxDecoration(
              gradient: RadialGradient(
                center: const AlignmentDirectional(
                  0.75,
                  -0.8,
                ).resolve(Directionality.of(context)),
                radius: 0.9,
                colors: [
                  (dark ? const Color(0xFF14606A) : const Color(0xFF2A8C98))
                      .withValues(alpha: 0.85),
                  Colors.transparent,
                ],
              ),
            ),
          ),
          PositionedDirectional(
            end: -110,
            top: 30,
            child: Opacity(
              opacity: 0.07,
              child: Image.asset(
                'assets/munaxa-symbol.png',
                width: 360,
                color: Colors.white,
                colorBlendMode: BlendMode.srcIn,
                excludeFromSemantics: true,
              ),
            ),
          ),
        ],
      ),
    );
  }
}

/// A capsule on the teal top: a small live dot (optional) and a short status line.
class StudentStatusChip extends StatelessWidget {
  const StudentStatusChip({super.key, required this.text, this.live = false});

  final String text;
  final bool live;

  @override
  Widget build(BuildContext context) {
    return DecoratedBox(
      decoration: BoxDecoration(
        color: Colors.white.withValues(alpha: 0.14),
        borderRadius: BorderRadius.circular(16),
        border: Border.all(
          color: Colors.white.withValues(alpha: 0.25),
          width: 0.5,
        ),
      ),
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 7),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            if (live) ...[
              Container(
                width: 8,
                height: 8,
                decoration: BoxDecoration(
                  color: const Color(0xFF7FD6A5),
                  shape: BoxShape.circle,
                  boxShadow: [
                    BoxShadow(
                      color: const Color(0xFF7FD6A5).withValues(alpha: 0.35),
                      spreadRadius: 3,
                    ),
                  ],
                ),
              ),
              const SizedBox(width: 8),
            ],
            Flexible(
              child: Text(
                text,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: Theme.of(context).textTheme.labelLarge?.copyWith(
                  color: Colors.white,
                  fontWeight: FontWeight.w600,
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// A Student tab in the Parent app's look: the teal top stays still with the date or a small
/// line, the large white title and a status chip; the light panel, with a grabber, slides up over
/// it. The bell, language and account buttons sit on the top in white glass, and once the title
/// has scrolled away a small title takes its place in the bar.
class StudentTealPage extends StatefulWidget {
  const StudentTealPage({
    super.key,
    required this.title,
    required this.slivers,
    required this.onRefresh,
    this.eyebrow,
    this.chip,
  });

  final String title;
  final String? eyebrow;
  final Widget? chip;
  final List<Widget> slivers;
  final Future<void> Function() onRefresh;

  @override
  State<StudentTealPage> createState() => _StudentTealPageState();
}

class _StudentTealPageState extends State<StudentTealPage> {
  static const _bar = 56.0;
  final _scrolled = ValueNotifier<bool>(false);

  @override
  void dispose() {
    _scrolled.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final safeTop = MediaQuery.paddingOf(context).top;
    final bottom = MediaQuery.paddingOf(context).bottom;
    final small = widget.eyebrow;
    final chip = widget.chip;
    // Eyebrow line, title, chip, and the space under them before the panel starts.
    final heroContent =
        (small != null ? 22.0 : 0) + 44 + (chip != null ? 46 : 0) + 24;
    final panelTop = safeTop + _bar + heroContent - 8;
    final topHeight = panelTop + 60;
    final white = Colors.white;

    Widget buttons() => Theme(
      data: theme.copyWith(
        iconTheme: theme.iconTheme.copyWith(color: white),
        iconButtonTheme: IconButtonThemeData(
          style: IconButton.styleFrom(
            foregroundColor: white,
            backgroundColor: white.withValues(alpha: 0.16),
            fixedSize: const Size(44, 44),
            shape: CircleBorder(
              side: BorderSide(color: white.withValues(alpha: 0.3), width: 0.5),
            ),
          ),
        ),
        textTheme: theme.textTheme.apply(bodyColor: white, displayColor: white),
      ),
      child: const Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          MessagesBellButton(),
          SizedBox(width: 6),
          LocaleToggleButton(),
          SizedBox(width: 6),
          AccountMenuButton(),
        ],
      ),
    );

    return ColoredBox(
      color: studentPageColor(context),
      child: Stack(
        children: [
          Positioned(
            top: 0,
            left: 0,
            right: 0,
            child: StudentTealTop(height: topHeight),
          ),
          // The words on the top: still, under the panel.
          PositionedDirectional(
            top: safeTop + _bar,
            start: AppSpace.screen + 4,
            end: AppSpace.screen,
            child: ExcludeSemantics(
              excluding: false,
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  if (small != null)
                    Text(
                      small,
                      maxLines: 1,
                      style: theme.textTheme.titleSmall?.copyWith(
                        color: white.withValues(alpha: 0.8),
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                  Semantics(
                    header: true,
                    child: Text(
                      widget.title,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: theme.textTheme.headlineLarge?.copyWith(
                        color: white,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                  ),
                  if (chip != null) ...[const SizedBox(height: 10), chip],
                ],
              ),
            ),
          ),
          NotificationListener<ScrollUpdateNotification>(
            onNotification: (n) {
              if (n.depth == 0) {
                _scrolled.value = n.metrics.pixels > heroContent - 30;
              }
              return false;
            },
            child: RefreshIndicator.adaptive(
              onRefresh: widget.onRefresh,
              edgeOffset: safeTop + _bar,
              child: CustomScrollView(
                slivers: [
                  // See-through space over the top. Taps here reach nothing below, so the top
                  // holds only words; its buttons live in the bar.
                  SliverToBoxAdapter(child: SizedBox(height: panelTop)),
                  DecoratedSliver(
                    decoration: BoxDecoration(
                      color: studentPageColor(context),
                      borderRadius: const BorderRadius.vertical(
                        top: Radius.circular(28),
                      ),
                    ),
                    sliver: SliverMainAxisGroup(
                      slivers: [
                        SliverToBoxAdapter(
                          child: Center(
                            child: Container(
                              width: 36,
                              height: 5,
                              margin: const EdgeInsets.only(top: 8, bottom: 2),
                              decoration: BoxDecoration(
                                color: theme.colorScheme.outline.withValues(
                                  alpha: 0.45,
                                ),
                                borderRadius: BorderRadius.circular(3),
                              ),
                            ),
                          ),
                        ),
                        ...widget.slivers,
                        SliverToBoxAdapter(
                          child: SizedBox(height: bottom + AppSpace.xxl + 72),
                        ),
                      ],
                    ),
                  ),
                ],
              ),
            ),
          ),
          // The bar: the same teal, cut to the bar's height, so the panel slides under it.
          Positioned(
            top: 0,
            left: 0,
            right: 0,
            height: safeTop + _bar,
            child: ClipRect(
              child: Stack(
                children: [
                  Positioned(
                    top: 0,
                    left: 0,
                    right: 0,
                    child: StudentTealTop(height: topHeight),
                  ),
                  Positioned.fill(
                    top: safeTop,
                    child: Padding(
                      padding: const EdgeInsetsDirectional.fromSTEB(
                        AppSpace.screen,
                        0,
                        AppSpace.md,
                        0,
                      ),
                      child: Row(
                        children: [
                          Expanded(
                            child: ValueListenableBuilder<bool>(
                              valueListenable: _scrolled,
                              builder: (context, scrolled, _) =>
                                  AnimatedOpacity(
                                    opacity: scrolled ? 1 : 0,
                                    duration: const Duration(milliseconds: 180),
                                    child: Text(
                                      widget.title,
                                      maxLines: 1,
                                      overflow: TextOverflow.ellipsis,
                                      style: theme.textTheme.titleMedium
                                          ?.copyWith(
                                            color: white,
                                            fontWeight: FontWeight.w600,
                                          ),
                                    ),
                                  ),
                            ),
                          ),
                          buttons(),
                        ],
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }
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
      padding: const EdgeInsetsDirectional.fromSTEB(
        AppSpace.screen,
        AppSpace.sm,
        AppSpace.sm,
        0,
      ),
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
                    style: theme.textTheme.labelLarge?.copyWith(
                      color: theme.colorScheme.onSurfaceVariant,
                    ),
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
                    style: theme.textTheme.headlineLarge?.copyWith(
                      fontWeight: FontWeight.w700,
                    ),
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
  const StudentSectionTitle({
    super.key,
    required this.title,
    this.action,
    this.onAction,
  });

  final String title;
  final String? action;
  final VoidCallback? onAction;

  @override
  Widget build(BuildContext context) {
    final label = action;
    return Padding(
      padding: const EdgeInsetsDirectional.fromSTEB(
        AppSpace.screen,
        AppSpace.xl,
        AppSpace.sm,
        AppSpace.xs,
      ),
      child: Row(
        children: [
          Expanded(
            child: Semantics(
              header: true,
              child: Text(
                title,
                style: Theme.of(
                  context,
                ).textTheme.titleLarge?.copyWith(fontWeight: FontWeight.w700),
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
        // Grouped cells: no edge on the grey page; a faint one in dark mode.
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(AppRadius.lg + 2),
          side: Theme.of(context).brightness == Brightness.dark
              ? BorderSide(color: colors.outlineVariant.withValues(alpha: 0.5))
              : BorderSide.none,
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
              ? (Theme.of(context).brightness == Brightness.dark
                    ? colors.surface
                    : colors.onPrimary)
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
        color: urgent
            ? StudentWarm.dark.withValues(alpha: dark ? 0.22 : 0.4)
            : colors.primaryContainer,
        borderRadius: BorderRadius.circular(999),
      ),
      child: Padding(
        padding: const EdgeInsets.symmetric(
          horizontal: AppSpace.md,
          vertical: AppSpace.xs,
        ),
        child: Text(
          label,
          style: theme.textTheme.labelLarge?.copyWith(
            fontWeight: FontWeight.w700,
            color: urgent
                ? StudentWarm.text(context)
                : colors.onPrimaryContainer,
          ),
        ),
      ),
    );
  }
}

/// A quiet line of text for empty and error states inside a panel.
class StudentQuiet extends StatelessWidget {
  const StudentQuiet({
    super.key,
    required this.text,
    this.action,
    this.onAction,
  });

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
                style: Theme.of(context).textTheme.bodyLarge?.copyWith(
                  color: Theme.of(context).colorScheme.onSurfaceVariant,
                ),
              ),
            ),
            if (label != null)
              TextButton(onPressed: onAction, child: Text(label)),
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
