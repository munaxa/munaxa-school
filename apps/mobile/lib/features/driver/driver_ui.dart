import 'dart:ui' show ImageFilter;

import 'package:flutter/material.dart';

/// The Munaxa Driver look (owner, 26 Dec 2026): the same family as the Parent, Teacher and
/// Student apps (a still teal top with a faint Munaxa M, a light panel that slides over it, a
/// floating glass tab bar), with a layout built around the trip: big targets, one big button.

abstract final class DriverColors {
  static const deep = Color(0xFF063F47);
  static const mid = Color(0xFF0B5A65);
  static const darkDeep = Color(0xFF06353C);
  static const darkMid = Color(0xFF0E5965);
  static const gold = Color(0xFFF7B733);
  static const live = Color(0xFF7FD6A5);
  static const end = Color(0xFFD70015);
  static const endDark = Color(0xFFE5243B);

  static bool dark(BuildContext context) => Theme.of(context).brightness == Brightness.dark;

  /// The page under the panel: iOS grouped grey in light, the surface in dark.
  static Color page(BuildContext context) =>
      dark(context) ? Theme.of(context).colorScheme.surface : const Color(0xFFF2F2F7);

  /// A card on the page.
  static Color card(BuildContext context) =>
      dark(context) ? Theme.of(context).colorScheme.surfaceContainerHigh : Colors.white;

  static LinearGradient lead(BuildContext context) => LinearGradient(
    begin: AlignmentDirectional.topStart.resolve(Directionality.of(context)),
    end: AlignmentDirectional.bottomEnd.resolve(Directionality.of(context)),
    colors: dark(context) ? const [darkMid, darkDeep] : const [mid, deep],
  );

  static Color endColour(BuildContext context) => dark(context) ? endDark : end;
}

/// The still teal top: brand teal fading darker, a soft light at the top end, a faint M.
class DriverTealTop extends StatelessWidget {
  const DriverTealTop({super.key, required this.height});

  final double height;

  @override
  Widget build(BuildContext context) {
    final dark = DriverColors.dark(context);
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
                center: const AlignmentDirectional(0.75, -0.8).resolve(Directionality.of(context)),
                radius: 0.9,
                colors: [
                  (dark ? const Color(0xFF14606A) : const Color(0xFF2A8C98)).withValues(
                    alpha: 0.85,
                  ),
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

/// A Driver tab: [hero] sits still on the teal top ([heroHeight] tall) and the panel of
/// [children] slides up over it. [action] (End trip) floats above the tab bar.
class DriverPage extends StatelessWidget {
  const DriverPage({
    super.key,
    required this.hero,
    required this.heroHeight,
    required this.children,
    this.onRefresh,
    this.action,
  });

  final Widget hero;
  final double heroHeight;
  final List<Widget> children;
  final Future<void> Function()? onRefresh;
  final Widget? action;

  /// Room the floating tab bar takes at the bottom.
  static double tabBarRoom(BuildContext context) {
    final bottom = MediaQuery.paddingOf(context).bottom;
    return 64 + (bottom > 0 ? bottom : 12) + 8;
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final safeTop = MediaQuery.paddingOf(context).top;
    final panelTop = safeTop + 12 + heroHeight;
    final topHeight = panelTop + 60;
    final room = tabBarRoom(context);
    final actionRoom = action == null ? 0.0 : 64 + 16;

    Widget scroll = CustomScrollView(
      physics: const AlwaysScrollableScrollPhysics(),
      slivers: [
        SliverToBoxAdapter(child: SizedBox(height: panelTop)),
        DecoratedSliver(
          decoration: BoxDecoration(
            color: DriverColors.page(context),
            borderRadius: const BorderRadius.vertical(top: Radius.circular(28)),
          ),
          sliver: SliverPadding(
            padding: EdgeInsets.fromLTRB(16, 0, 16, room + actionRoom + 24),
            sliver: SliverList.list(
              children: [
                Center(
                  child: Container(
                    width: 36,
                    height: 5,
                    margin: const EdgeInsets.only(top: 8, bottom: 14),
                    decoration: BoxDecoration(
                      color: theme.colorScheme.outline.withValues(alpha: 0.45),
                      borderRadius: BorderRadius.circular(3),
                    ),
                  ),
                ),
                ...children,
              ],
            ),
          ),
        ),
        SliverFillRemaining(
          hasScrollBody: false,
          child: ColoredBox(color: DriverColors.page(context)),
        ),
      ],
    );
    if (onRefresh != null) {
      scroll = RefreshIndicator.adaptive(onRefresh: onRefresh!, edgeOffset: safeTop, child: scroll);
    }

    return ColoredBox(
      color: DriverColors.page(context),
      child: Stack(
        children: [
          Positioned(top: 0, left: 0, right: 0, child: DriverTealTop(height: topHeight)),
          PositionedDirectional(
            top: safeTop + 12,
            start: 20,
            end: 20,
            child: DefaultTextStyle.merge(
              style: const TextStyle(color: Colors.white),
              child: hero,
            ),
          ),
          scroll,
          // The status bar keeps the teal behind it while the panel slides under.
          Positioned(
            top: 0,
            left: 0,
            right: 0,
            height: safeTop,
            child: ClipRect(
              child: OverflowBox(
                alignment: Alignment.topCenter,
                maxHeight: topHeight,
                child: DriverTealTop(height: topHeight),
              ),
            ),
          ),
          if (action != null) Positioned(left: 16, right: 16, bottom: room + 8, child: action!),
        ],
      ),
    );
  }
}

/// The small line above a large title on the teal top.
class DriverEyebrow extends StatelessWidget {
  const DriverEyebrow(this.text, {super.key});

  final String text;

  @override
  Widget build(BuildContext context) {
    return Text(
      text,
      maxLines: 1,
      overflow: TextOverflow.ellipsis,
      style: Theme.of(context).textTheme.titleSmall?.copyWith(
        color: Colors.white.withValues(alpha: 0.82),
        fontWeight: FontWeight.w600,
      ),
    );
  }
}

/// The large white title on the teal top.
class DriverTitle extends StatelessWidget {
  const DriverTitle(this.text, {super.key});

  final String text;

  @override
  Widget build(BuildContext context) {
    return Semantics(
      header: true,
      child: Text(
        text,
        maxLines: 1,
        overflow: TextOverflow.ellipsis,
        style: Theme.of(context).textTheme.headlineMedium?.copyWith(
          color: Colors.white,
          fontWeight: FontWeight.w700,
          letterSpacing: -0.4,
        ),
      ),
    );
  }
}

/// A capsule on the teal top with a dot: green while sharing, gold when there is no signal.
class DriverStatusChip extends StatelessWidget {
  const DriverStatusChip({super.key, required this.text, this.warn = false, this.dot = true});

  final String text;
  final bool warn;
  final bool dot;

  @override
  Widget build(BuildContext context) {
    final colour = warn ? DriverColors.gold : DriverColors.live;
    return DecoratedBox(
      decoration: BoxDecoration(
        color: dot ? colour.withValues(alpha: 0.18) : Colors.white.withValues(alpha: 0.14),
        borderRadius: BorderRadius.circular(16),
        border: Border.all(
          color: dot ? colour.withValues(alpha: 0.5) : Colors.white.withValues(alpha: 0.25),
          width: 0.5,
        ),
      ),
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 7),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            if (dot) ...[
              Container(
                width: 8,
                height: 8,
                decoration: BoxDecoration(
                  color: colour,
                  shape: BoxShape.circle,
                  boxShadow: [BoxShadow(color: colour.withValues(alpha: 0.3), spreadRadius: 4)],
                ),
              ),
              const SizedBox(width: 10),
            ],
            Flexible(
              child: Text(
                text,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: Theme.of(
                  context,
                ).textTheme.labelLarge?.copyWith(color: Colors.white, fontWeight: FontWeight.w600),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// One trip in the trip switch: white when picked, frosted glass otherwise (owner video, 29 Dec 2026).
class DriverTripPill extends StatelessWidget {
  const DriverTripPill({
    super.key,
    required this.label,
    required this.time,
    required this.selected,
    this.onTap,
  });

  final String label;
  final String? time;
  final bool selected;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final fg = selected ? DriverColors.deep : Colors.white;
    return Semantics(
      button: true,
      selected: selected,
      child: Material(
        color: selected ? Colors.white : Colors.white.withValues(alpha: 0.14),
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(14),
          side: selected ? BorderSide.none : BorderSide(color: Colors.white.withValues(alpha: 0.22)),
        ),
        child: InkWell(
          onTap: onTap,
          borderRadius: BorderRadius.circular(14),
          child: ConstrainedBox(
            constraints: const BoxConstraints(minHeight: 54),
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 7),
              child: Column(
                mainAxisAlignment: MainAxisAlignment.center,
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    label,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: theme.textTheme.labelMedium?.copyWith(
                      color: fg.withValues(alpha: selected ? 0.9 : 0.85),
                    ),
                  ),
                  if (time != null && time!.isNotEmpty)
                    Text(
                      time!,
                      style: theme.textTheme.titleMedium?.copyWith(
                        color: fg,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// The one dark teal card of a tab, with a big white button.
class DriverLeadCard extends StatelessWidget {
  const DriverLeadCard({
    super.key,
    required this.eyebrow,
    required this.title,
    required this.line,
    this.button,
  });

  final String eyebrow;
  final String title;
  final String line;
  final Widget? button;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return DecoratedBox(
      decoration: BoxDecoration(
        gradient: DriverColors.lead(context),
        borderRadius: BorderRadius.circular(24),
      ),
      child: Padding(
        padding: const EdgeInsets.all(18),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              eyebrow,
              style: theme.textTheme.labelLarge?.copyWith(
                color: Colors.white.withValues(alpha: 0.85),
              ),
            ),
            const SizedBox(height: 4),
            Text(
              title,
              style: theme.textTheme.headlineSmall?.copyWith(
                color: Colors.white,
                fontWeight: FontWeight.w700,
              ),
            ),
            const SizedBox(height: 2),
            Text(
              line,
              style: theme.textTheme.bodyMedium?.copyWith(
                color: Colors.white.withValues(alpha: 0.85),
              ),
            ),
            if (button != null) ...[const SizedBox(height: 16), button!],
          ],
        ),
      ),
    );
  }
}

/// A big round button (64 high): white on the teal card, red for End trip.
class DriverBigButton extends StatelessWidget {
  const DriverBigButton({
    super.key,
    required this.label,
    required this.icon,
    required this.background,
    required this.foreground,
    this.onPressed,
    this.shadow = false,
  });

  final String label;
  final IconData icon;
  final Color background;
  final Color foreground;
  final VoidCallback? onPressed;
  final bool shadow;

  @override
  Widget build(BuildContext context) {
    return DecoratedBox(
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(32),
        boxShadow: shadow
            ? [
                BoxShadow(
                  color: background.withValues(alpha: 0.45),
                  blurRadius: 24,
                  offset: const Offset(0, 10),
                ),
              ]
            : null,
      ),
      child: SizedBox(
        width: double.infinity,
        height: 64,
        child: FilledButton.icon(
          style: FilledButton.styleFrom(
            backgroundColor: background,
            foregroundColor: foreground,
            disabledBackgroundColor: background.withValues(alpha: 0.6),
            disabledForegroundColor: foreground.withValues(alpha: 0.7),
            shape: const StadiumBorder(),
            textStyle: Theme.of(
              context,
            ).textTheme.titleLarge?.copyWith(fontWeight: FontWeight.w700),
          ),
          onPressed: onPressed,
          icon: Icon(icon, size: 28),
          label: Text(label),
        ),
      ),
    );
  }
}

/// A section heading on the panel, with an optional quiet note at the end.
class DriverSection extends StatelessWidget {
  const DriverSection(this.title, {super.key, this.note});

  final String title;
  final String? note;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Padding(
      padding: const EdgeInsets.fromLTRB(4, 24, 4, 10),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.baseline,
        textBaseline: TextBaseline.alphabetic,
        children: [
          Expanded(
            child: Semantics(
              header: true,
              child: Text(
                title,
                style: theme.textTheme.titleLarge?.copyWith(fontWeight: FontWeight.w700),
              ),
            ),
          ),
          if (note != null)
            Text(
              note!,
              style: theme.textTheme.bodyMedium?.copyWith(color: theme.colorScheme.primary),
            ),
        ],
      ),
    );
  }
}

/// A rounded group of rows with thin lines between them.
class DriverGroup extends StatelessWidget {
  const DriverGroup({super.key, required this.children});

  final List<Widget> children;

  @override
  Widget build(BuildContext context) {
    final line = Theme.of(context).colorScheme.outlineVariant.withValues(alpha: 0.6);
    return Material(
      color: DriverColors.card(context),
      borderRadius: BorderRadius.circular(18),
      clipBehavior: Clip.antiAlias,
      child: Column(
        children: [
          for (var i = 0; i < children.length; i++) ...[
            if (i > 0) Divider(height: 0.5, thickness: 0.5, indent: 58, color: line),
            children[i],
          ],
        ],
      ),
    );
  }
}

/// The numbered stops of a trip; times only where the school set them.
class DriverStopRow extends StatelessWidget {
  const DriverStopRow({super.key, required this.number, required this.name, this.time});

  final int number;
  final String name;
  final String? time;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final scheme = theme.colorScheme;
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
      child: Row(
        children: [
          Container(
            width: 28,
            height: 28,
            alignment: Alignment.center,
            decoration: BoxDecoration(
              color: scheme.onSurface.withValues(alpha: 0.08),
              shape: BoxShape.circle,
            ),
            child: Text(
              '$number',
              style: theme.textTheme.labelMedium?.copyWith(
                fontWeight: FontWeight.w700,
                color: scheme.onSurfaceVariant,
              ),
            ),
          ),
          const SizedBox(width: 14),
          Expanded(
            child: Text(
              name,
              style: theme.textTheme.bodyLarge?.copyWith(fontWeight: FontWeight.w600),
            ),
          ),
          if (time != null && time!.isNotEmpty)
            Text(time!, style: theme.textTheme.bodyLarge?.copyWith(fontWeight: FontWeight.w600)),
        ],
      ),
    );
  }
}

/// A settings-style row: a small coloured square icon, a title (and line), and an end.
class DriverRow extends StatelessWidget {
  const DriverRow({
    super.key,
    required this.title,
    this.icon,
    this.iconColour,
    this.subtitle,
    this.value,
    this.onTap,
    this.chevron = true,
  });

  final String title;
  final IconData? icon;
  final Color? iconColour;
  final String? subtitle;
  final String? value;
  final VoidCallback? onTap;
  final bool chevron;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final scheme = theme.colorScheme;
    return InkWell(
      onTap: onTap,
      child: ConstrainedBox(
        constraints: const BoxConstraints(minHeight: 52),
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
          child: Row(
            children: [
              if (icon != null) ...[
                Container(
                  width: 30,
                  height: 30,
                  decoration: BoxDecoration(
                    color: iconColour ?? scheme.primary,
                    borderRadius: BorderRadius.circular(8),
                  ),
                  child: Icon(icon, size: 18, color: Colors.white),
                ),
                const SizedBox(width: 12),
              ],
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(title, style: theme.textTheme.bodyLarge),
                    if (subtitle != null)
                      Text(
                        subtitle!,
                        style: theme.textTheme.bodyMedium?.copyWith(color: scheme.onSurfaceVariant),
                      ),
                  ],
                ),
              ),
              if (value != null)
                Text(
                  value!,
                  style: theme.textTheme.bodyLarge?.copyWith(color: scheme.onSurfaceVariant),
                ),
              if (chevron && onTap != null)
                Icon(
                  Directionality.of(context) == TextDirection.rtl
                      ? Icons.chevron_left_rounded
                      : Icons.chevron_right_rounded,
                  color: scheme.onSurfaceVariant.withValues(alpha: 0.6),
                ),
            ],
          ),
        ),
      ),
    );
  }
}

/// The Driver app's tabs in a floating frosted capsule.
class DriverGlassTabBar extends StatelessWidget {
  const DriverGlassTabBar({
    super.key,
    required this.index,
    required this.onSelect,
    required this.items,
  });

  final int index;
  final ValueChanged<int> onSelect;
  final List<({String label, IconData icon, IconData selected})> items;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final colors = theme.colorScheme;
    final dark = theme.brightness == Brightness.dark;
    final bottom = MediaQuery.paddingOf(context).bottom;
    return Padding(
      padding: EdgeInsets.fromLTRB(48, 8, 48, bottom > 0 ? bottom : 12),
      child: DecoratedBox(
        decoration: BoxDecoration(
          borderRadius: BorderRadius.circular(999),
          boxShadow: [
            BoxShadow(
              color: colors.shadow.withValues(alpha: dark ? 0.4 : 0.12),
              blurRadius: 24,
              offset: const Offset(0, 8),
            ),
          ],
        ),
        child: ClipRRect(
          borderRadius: BorderRadius.circular(999),
          child: BackdropFilter(
            filter: ImageFilter.blur(sigmaX: 20, sigmaY: 20),
            child: DecoratedBox(
              decoration: BoxDecoration(
                color: (dark ? colors.surfaceContainerHigh : colors.surface).withValues(
                  alpha: 0.82,
                ),
                borderRadius: BorderRadius.circular(999),
                border: Border.all(color: colors.outlineVariant.withValues(alpha: 0.6)),
              ),
              child: SizedBox(
                height: 64,
                child: Row(
                  children: [
                    for (var i = 0; i < items.length; i++)
                      Expanded(
                        child: _TabButton(
                          item: items[i],
                          selected: i == index,
                          onTap: () => onSelect(i),
                        ),
                      ),
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class _TabButton extends StatelessWidget {
  const _TabButton({required this.item, required this.selected, required this.onTap});

  final ({String label, IconData icon, IconData selected}) item;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final colors = theme.colorScheme;
    final dark = theme.brightness == Brightness.dark;
    final on = dark ? colors.onSurface : colors.primary;
    final color = selected ? on : colors.onSurfaceVariant;
    return Semantics(
      selected: selected,
      button: true,
      label: item.label,
      child: ExcludeSemantics(
        child: InkResponse(
          onTap: onTap,
          radius: 32,
          child: Column(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              AnimatedContainer(
                duration: MediaQuery.disableAnimationsOf(context)
                    ? Duration.zero
                    : const Duration(milliseconds: 220),
                padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 3),
                decoration: BoxDecoration(
                  color: selected ? colors.primaryContainer : Colors.transparent,
                  borderRadius: BorderRadius.circular(999),
                ),
                child: Icon(selected ? item.selected : item.icon, size: 24, color: color),
              ),
              const SizedBox(height: 2),
              Text(
                item.label,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: theme.textTheme.labelSmall?.copyWith(
                  color: color,
                  fontWeight: FontWeight.w600,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
