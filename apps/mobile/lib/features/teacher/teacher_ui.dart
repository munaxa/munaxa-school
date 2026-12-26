import 'dart:ui' show ImageFilter;

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:intl/intl.dart' show DateFormat;

import '../../core/theme/school_palette.dart';
import '../../l10n/strings.dart';
import '../communication/messages_screen.dart';
import '../communication/notifications_providers.dart';

/// The Teacher app's look. It belongs to the same family as the Parent app (a still teal top with
/// the faint Munaxa M, a panel that slides over it, a floating glass tab bar, folder tabs and one
/// teal card with a white button) with a layout of its own around the teacher's day.
///
/// Every colour comes from the platform School palette ([SchoolBrand], [SchoolLight],
/// [SchoolDark]); the warm gold is the palette's `accent-warm`.
abstract final class TeacherColors {
  /// `accent-warm` of the platform School palette (light and dark).
  static const warmLight = Color(0xFFE29020);
  static const warmDark = Color(0xFFFFBB71);

  /// Text on the gold, readable in both modes.
  static const onWarm = SchoolBrand.shade950;

  static bool dark(BuildContext context) => Theme.of(context).brightness == Brightness.dark;

  static Color warm(BuildContext context) => dark(context) ? warmDark : warmLight;

  /// The page under the panels (a grey step below the white cells in light mode).
  static Color page(BuildContext context) =>
      dark(context) ? SchoolDark.background : SchoolLight.muted;

  /// A grouped cell.
  static Color cell(BuildContext context) => dark(context) ? SchoolDark.card : SchoolLight.card;

  /// A quiet fill (segmented controls, chips, empty score boxes).
  static Color fill(BuildContext context) => dark(context) ? SchoolDark.muted : SchoolLight.muted;

  /// Brand colour for text, bars and icons on the page.
  static Color tint(BuildContext context) =>
      dark(context) ? SchoolBrand.shade300 : SchoolBrand.shade800;

  static Color muted(BuildContext context) =>
      dark(context) ? SchoolDark.mutedForeground : SchoolLight.mutedForeground;

  static Color separator(BuildContext context) =>
      dark(context) ? SchoolDark.secondary : SchoolLight.border;

  static Color success(BuildContext context) =>
      dark(context) ? SchoolDark.successStrong : SchoolLight.successStrong;

  static Color warning(BuildContext context) =>
      dark(context) ? SchoolDark.warningStrong : SchoolLight.warningStrong;

  static Color danger(BuildContext context) =>
      dark(context) ? SchoolDark.destructiveStrong : SchoolLight.destructiveStrong;

  /// The teal card's gradient.
  static LinearGradient lead(BuildContext context) => LinearGradient(
    begin: AlignmentDirectional.topStart,
    end: AlignmentDirectional.bottomEnd,
    colors: dark(context)
        ? const [SchoolBrand.shade700, SchoolBrand.shade900]
        : const [SchoolBrand.shade700, SchoolBrand.shade800],
  );

  /// Class badges ("6B"): brand shades, one per class in the order the classes come.
  static const badges = [
    SchoolBrand.shade800,
    SchoolBrand.shade500,
    SchoolBrand.shade950,
    SchoolBrand.shade600,
    SchoolBrand.shade900,
    SchoolBrand.shade400,
  ];
}

/// "Sunday, 27 December" in the app's language.
String longDay(DateTime d, String lang) => DateFormat('EEEE, d MMMM', lang).format(d);

/// "Sunday" in the app's language.
String weekdayName(DateTime d, String lang) => DateFormat('EEEE', lang).format(d);

/// "27 Dec" in the app's language.
String shortDate(DateTime d, String lang) => DateFormat('d MMM', lang).format(d);

/// The still teal background of the top of a tab, with the faint M on the end side.
class TealTopBackground extends StatelessWidget {
  const TealTopBackground({super.key, required this.height});

  final double height;

  @override
  Widget build(BuildContext context) {
    final dark = TeacherColors.dark(context);
    return SizedBox(
      height: height,
      width: double.infinity,
      child: DecoratedBox(
        decoration: BoxDecoration(
          gradient: LinearGradient(
            begin: Alignment.topCenter,
            end: Alignment.bottomCenter,
            colors: dark
                ? const [SchoolBrand.shade900, SchoolBrand.shade950]
                : const [SchoolBrand.shade700, SchoolBrand.shade900],
          ),
        ),
        child: Stack(
          children: [
            PositionedDirectional(
              end: -110,
              top: 40,
              child: Opacity(
                opacity: 0.07,
                child: CustomPaint(size: const Size(380, 380), painter: _MPainter()),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _MPainter extends CustomPainter {
  @override
  void paint(Canvas canvas, Size size) {
    final k = size.width / 512;
    final p = Paint()
      ..color = Colors.white
      ..style = PaintingStyle.stroke
      ..strokeWidth = 98 * k
      ..strokeCap = StrokeCap.round;
    final path = Path()
      ..moveTo(183 * k, 153 * k)
      ..lineTo(76 * k, 358 * k)
      ..moveTo(183 * k, 153 * k)
      ..lineTo(277 * k, 358 * k)
      ..moveTo(334 * k, 153 * k)
      ..lineTo(432 * k, 358 * k);
    canvas.drawPath(path, p);
  }

  @override
  bool shouldRepaint(covariant CustomPainter oldDelegate) => false;
}

/// A tab with a still teal top and a panel that slides over it as the page scrolls.
///
/// [header] is drawn on the teal (white text); [children] go in the panel. The header scrolls
/// with the list but is held in place, so the panel moves over it while its buttons stay tappable
/// until the panel covers them.
class SlidingPanelPage extends StatefulWidget {
  const SlidingPanelPage({
    super.key,
    required this.header,
    required this.children,
    this.onRefresh,
    this.bottomPadding = 120,
  });

  final Widget header;
  final List<Widget> children;
  final Future<void> Function()? onRefresh;
  final double bottomPadding;

  @override
  State<SlidingPanelPage> createState() => _SlidingPanelPageState();
}

class _SlidingPanelPageState extends State<SlidingPanelPage> {
  final _controller = ScrollController();

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final top = MediaQuery.paddingOf(context).top;
    final list = ListView(
      controller: _controller,
      physics: const AlwaysScrollableScrollPhysics(),
      padding: EdgeInsets.zero,
      children: [
        AnimatedBuilder(
          animation: _controller,
          builder: (context, child) {
            final offset = _controller.hasClients ? _controller.offset.clamp(0.0, 2000.0) : 0.0;
            return Transform.translate(offset: Offset(0, offset), child: child);
          },
          child: Padding(
            padding: EdgeInsets.fromLTRB(20, top + 8, 20, 22),
            child: DefaultTextStyle.merge(
              style: const TextStyle(color: Colors.white),
              child: IconTheme.merge(
                data: const IconThemeData(color: Colors.white),
                child: widget.header,
              ),
            ),
          ),
        ),
        Container(
          constraints: BoxConstraints(minHeight: MediaQuery.sizeOf(context).height * 0.7),
          decoration: BoxDecoration(
            color: TeacherColors.page(context),
            borderRadius: const BorderRadius.vertical(top: Radius.circular(28)),
          ),
          padding: EdgeInsets.fromLTRB(16, 10, 16, widget.bottomPadding),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [const PanelGrabber(), ...widget.children],
          ),
        ),
      ],
    );
    return ColoredBox(
      color: TeacherColors.page(context),
      child: Stack(
        children: [
          const TealTopBackground(height: 420),
          if (widget.onRefresh != null)
            RefreshIndicator(onRefresh: widget.onRefresh!, edgeOffset: top, child: list)
          else
            list,
        ],
      ),
    );
  }
}

/// The small bar at the top of a panel.
class PanelGrabber extends StatelessWidget {
  const PanelGrabber({super.key});

  @override
  Widget build(BuildContext context) => Center(
    child: Container(
      width: 36,
      height: 5,
      margin: const EdgeInsets.only(bottom: 12),
      decoration: BoxDecoration(
        color: TeacherColors.muted(context).withValues(alpha: 0.4),
        borderRadius: BorderRadius.circular(3),
      ),
    ),
  );
}

/// The large white title on the teal.
class TopTitle extends StatelessWidget {
  const TopTitle(this.text, {super.key});

  final String text;

  @override
  Widget build(BuildContext context) => Semantics(
    header: true,
    child: Padding(
      padding: const EdgeInsets.only(top: 2, bottom: 12),
      child: Text(
        text,
        maxLines: 2,
        overflow: TextOverflow.ellipsis,
        style: const TextStyle(
          color: Colors.white,
          fontSize: 32,
          height: 1.2,
          fontWeight: FontWeight.w700,
          letterSpacing: -0.4,
        ),
      ),
    ),
  );
}

/// The small line above the title (a date, "All my classes").
class TopEyebrow extends StatelessWidget {
  const TopEyebrow(this.text, {super.key});

  final String text;

  @override
  Widget build(BuildContext context) => Text(
    text,
    style: TextStyle(
      color: Colors.white.withValues(alpha: 0.82),
      fontSize: 15,
      fontWeight: FontWeight.w600,
    ),
  );
}

/// The glass chip under the title ("3 classes · 82 students").
class TopChip extends StatelessWidget {
  const TopChip(this.text, {super.key, this.live = false});

  final String text;
  final bool live;

  @override
  Widget build(BuildContext context) => Align(
    alignment: AlignmentDirectional.centerStart,
    child: Container(
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 7),
      decoration: BoxDecoration(
        color: Colors.white.withValues(alpha: 0.14),
        borderRadius: BorderRadius.circular(15),
        border: Border.all(color: Colors.white.withValues(alpha: 0.25), width: 0.5),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          if (live) ...[const LiveDot(), const SizedBox(width: 8)],
          Flexible(
            child: Text(
              text,
              overflow: TextOverflow.ellipsis,
              style: const TextStyle(
                color: Colors.white,
                fontSize: 14,
                fontWeight: FontWeight.w600,
              ),
            ),
          ),
        ],
      ),
    ),
  );
}

/// The green "happening now" dot.
class LiveDot extends StatelessWidget {
  const LiveDot({super.key});

  @override
  Widget build(BuildContext context) => Container(
    width: 8,
    height: 8,
    decoration: BoxDecoration(
      color: const Color(0xFF7FD6A5),
      shape: BoxShape.circle,
      boxShadow: [
        BoxShadow(color: const Color(0xFF7FD6A5).withValues(alpha: 0.3), spreadRadius: 4),
      ],
    ),
  );
}

/// A round glass button on the teal (the bell, the class megaphone).
class GlassIconButton extends StatelessWidget {
  const GlassIconButton({
    super.key,
    required this.icon,
    required this.tooltip,
    required this.onPressed,
    this.badge = 0,
  });

  final IconData icon;
  final String tooltip;
  final VoidCallback onPressed;
  final int badge;

  @override
  Widget build(BuildContext context) {
    return Tooltip(
      message: tooltip,
      child: Material(
        color: Colors.white.withValues(alpha: 0.16),
        shape: CircleBorder(
          side: BorderSide(color: Colors.white.withValues(alpha: 0.3), width: 0.5),
        ),
        child: InkWell(
          customBorder: const CircleBorder(),
          onTap: onPressed,
          child: SizedBox(
            width: 44,
            height: 44,
            child: Badge(
              isLabelVisible: badge > 0,
              label: Text(badge > 99 ? '99+' : '$badge'),
              alignment: AlignmentDirectional.topEnd,
              offset: const Offset(4, -4),
              child: Center(child: Icon(icon, color: Colors.white, size: 22)),
            ),
          ),
        ),
      ),
    );
  }
}

/// The messages bell on the teal: unread count, opens everything the school sent.
class TopBell extends ConsumerWidget {
  const TopBell({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(stringsProvider);
    final unread = ref.watch(unreadCountProvider).valueOrNull ?? 0;
    return GlassIconButton(
      icon: unread > 0 ? Icons.notifications : Icons.notifications_none,
      tooltip: s.t('messages.title'),
      badge: unread,
      onPressed: () => Navigator.of(
        context,
      ).push(MaterialPageRoute<void>(builder: (_) => const MessagesScreen())),
    );
  }
}

/// A line of the top: [start] (eyebrow or back link) and [end] (buttons).
class TopBar extends StatelessWidget {
  const TopBar({super.key, required this.start, this.end});

  final Widget start;
  final Widget? end;

  @override
  Widget build(BuildContext context) => SizedBox(
    height: 48,
    child: Row(
      children: [
        Expanded(child: start),
        ?end,
      ],
    ),
  );
}

/// One item of the floating glass tab bar.
class GlassTab {
  const GlassTab({required this.icon, required this.selectedIcon, required this.label});

  final IconData icon;
  final IconData selectedIcon;
  final String label;
}

/// The floating glass tab bar (light and dark), as in the Parent app.
class GlassTabBar extends StatelessWidget {
  const GlassTabBar({super.key, required this.tabs, required this.index, required this.onSelected});

  final List<GlassTab> tabs;
  final int index;
  final ValueChanged<int> onSelected;

  @override
  Widget build(BuildContext context) {
    final dark = TeacherColors.dark(context);
    final bottom = MediaQuery.paddingOf(context).bottom;
    return Padding(
      padding: EdgeInsets.fromLTRB(16, 0, 16, bottom > 0 ? bottom : 12),
      child: ClipRRect(
        borderRadius: BorderRadius.circular(32),
        child: BackdropFilter(
          filter: ImageFilter.blur(sigmaX: 24, sigmaY: 24),
          child: Container(
            height: 64,
            padding: const EdgeInsets.symmetric(horizontal: 5),
            decoration: BoxDecoration(
              color: dark
                  ? const Color(0xFF282A2E).withValues(alpha: 0.72)
                  : Colors.white.withValues(alpha: 0.72),
              borderRadius: BorderRadius.circular(32),
              border: Border.all(
                color: dark ? Colors.white.withValues(alpha: 0.12) : Colors.white,
                width: 0.5,
              ),
            ),
            child: Row(
              children: [
                for (var i = 0; i < tabs.length; i++)
                  Expanded(
                    child: Semantics(
                      selected: i == index,
                      button: true,
                      label: tabs[i].label,
                      excludeSemantics: true,
                      child: InkWell(
                        borderRadius: BorderRadius.circular(27),
                        onTap: () => onSelected(i),
                        child: AnimatedContainer(
                          duration: const Duration(milliseconds: 180),
                          height: 54,
                          decoration: BoxDecoration(
                            color: i == index ? TeacherColors.fill(context) : Colors.transparent,
                            borderRadius: BorderRadius.circular(27),
                          ),
                          child: Column(
                            mainAxisAlignment: MainAxisAlignment.center,
                            children: [
                              Icon(
                                i == index ? tabs[i].selectedIcon : tabs[i].icon,
                                size: 23,
                                color: i == index
                                    ? TeacherColors.tint(context)
                                    : Theme.of(context).colorScheme.onSurface,
                              ),
                              const SizedBox(height: 2),
                              Text(
                                tabs[i].label,
                                maxLines: 1,
                                overflow: TextOverflow.fade,
                                softWrap: false,
                                style: TextStyle(
                                  fontSize: 10.5,
                                  fontWeight: i == index ? FontWeight.w600 : FontWeight.w500,
                                  color: i == index
                                      ? TeacherColors.tint(context)
                                      : Theme.of(context).colorScheme.onSurface,
                                ),
                              ),
                            ],
                          ),
                        ),
                      ),
                    ),
                  ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

/// A section title in a panel, with an optional link at the end.
class PanelSection extends StatelessWidget {
  const PanelSection(this.title, {super.key, this.action, this.onAction});

  final String title;
  final String? action;
  final VoidCallback? onAction;

  @override
  Widget build(BuildContext context) {
    final label = action;
    return Padding(
      padding: const EdgeInsetsDirectional.fromSTEB(4, 22, 0, 8),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.center,
        children: [
          Expanded(
            child: Semantics(
              header: true,
              child: Text(
                title,
                style: const TextStyle(
                  fontSize: 22,
                  fontWeight: FontWeight.w700,
                  letterSpacing: -0.3,
                ),
              ),
            ),
          ),
          if (label != null)
            TextButton(
              onPressed: onAction,
              style: TextButton.styleFrom(foregroundColor: TeacherColors.tint(context)),
              child: Text(label, style: const TextStyle(fontSize: 15)),
            ),
        ],
      ),
    );
  }
}

/// A white rounded group of rows with hairlines between them.
class PanelGroup extends StatelessWidget {
  const PanelGroup({super.key, required this.children, this.indent = 58});

  final List<Widget> children;
  final double indent;

  @override
  Widget build(BuildContext context) {
    final rows = <Widget>[];
    for (var i = 0; i < children.length; i++) {
      if (i > 0) {
        rows.add(
          Padding(
            padding: EdgeInsetsDirectional.only(start: indent),
            child: Divider(height: 0.5, thickness: 0.5, color: TeacherColors.separator(context)),
          ),
        );
      }
      rows.add(children[i]);
    }
    return Material(
      color: TeacherColors.cell(context),
      borderRadius: BorderRadius.circular(18),
      clipBehavior: Clip.antiAlias,
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: rows),
    );
  }
}

/// One row of a [PanelGroup]: leading, title over subtitle, and a trailing widget.
class PanelRow extends StatelessWidget {
  const PanelRow({
    super.key,
    required this.title,
    this.subtitle,
    this.leading,
    this.trailing,
    this.below,
    this.onTap,
    this.chevron = false,
    this.titleStyle,
  });

  final String title;
  final String? subtitle;
  final Widget? leading;
  final Widget? trailing;
  final Widget? below;
  final VoidCallback? onTap;
  final bool chevron;
  final TextStyle? titleStyle;

  @override
  Widget build(BuildContext context) {
    final sub = subtitle;
    return InkWell(
      onTap: onTap,
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
        child: Row(
          children: [
            if (leading != null) ...[leading!, const SizedBox(width: 12)],
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    title,
                    style: titleStyle ?? const TextStyle(fontSize: 17, fontWeight: FontWeight.w600),
                  ),
                  if (sub != null && sub.isNotEmpty)
                    Padding(
                      padding: const EdgeInsets.only(top: 1),
                      child: Text(
                        sub,
                        maxLines: 3,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(
                          fontSize: 15,
                          height: 1.35,
                          color: TeacherColors.muted(context),
                        ),
                      ),
                    ),
                  ?below,
                ],
              ),
            ),
            if (trailing != null) ...[const SizedBox(width: 8), trailing!],
            if (chevron) ...[
              const SizedBox(width: 6),
              Icon(
                Directionality.of(context) == TextDirection.rtl
                    ? Icons.chevron_left
                    : Icons.chevron_right,
                size: 20,
                color: TeacherColors.muted(context).withValues(alpha: 0.6),
              ),
            ],
          ],
        ),
      ),
    );
  }
}

/// The one teal card of a screen: a label, a big figure, a line, and a white button.
class LeadCard extends StatelessWidget {
  const LeadCard({
    super.key,
    required this.label,
    this.value,
    this.unit,
    this.line,
    this.buttonLabel,
    this.buttonIcon,
    this.onButton,
    this.busy = false,
  });

  final String label;
  final String? value;
  final String? unit;
  final String? line;
  final String? buttonLabel;
  final IconData? buttonIcon;
  final VoidCallback? onButton;
  final bool busy;

  @override
  Widget build(BuildContext context) {
    final v = value;
    final l = line;
    final b = buttonLabel;
    return Container(
      padding: const EdgeInsets.all(18),
      decoration: BoxDecoration(
        gradient: TeacherColors.lead(context),
        borderRadius: BorderRadius.circular(22),
      ),
      child: Row(
        children: [
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  label,
                  style: TextStyle(
                    color: Colors.white.withValues(alpha: 0.88),
                    fontSize: 16,
                    fontWeight: FontWeight.w600,
                  ),
                ),
                if (v != null)
                  Text.rich(
                    TextSpan(
                      text: v,
                      children: [
                        if (unit != null)
                          TextSpan(text: ' $unit', style: const TextStyle(fontSize: 20)),
                      ],
                    ),
                    style: const TextStyle(
                      color: Colors.white,
                      fontSize: 44,
                      height: 1.15,
                      fontWeight: FontWeight.w700,
                      letterSpacing: -1,
                    ),
                  ),
                if (l != null)
                  Padding(
                    padding: EdgeInsets.only(top: v == null ? 4 : 0),
                    child: Text(
                      l,
                      style: TextStyle(
                        color: Colors.white.withValues(alpha: v == null ? 0.88 : 0.8),
                        fontSize: v == null ? 15 : 14,
                      ),
                    ),
                  ),
              ],
            ),
          ),
          if (b != null) ...[
            const SizedBox(width: 12),
            WhiteButton(label: b, icon: buttonIcon, onPressed: busy ? null : onButton),
          ],
        ],
      ),
    );
  }
}

/// The white pill button on teal.
class WhiteButton extends StatelessWidget {
  const WhiteButton({
    super.key,
    required this.label,
    this.icon,
    this.onPressed,
    this.expand = false,
  });

  final String label;
  final IconData? icon;
  final VoidCallback? onPressed;
  final bool expand;

  @override
  Widget build(BuildContext context) {
    final i = icon;
    // One line: a long label shrinks a little rather than wrapping.
    final text = FittedBox(fit: BoxFit.scaleDown, child: Text(label, maxLines: 1));
    final style = FilledButton.styleFrom(
      backgroundColor: Colors.white,
      foregroundColor: SchoolBrand.shade800,
      disabledBackgroundColor: Colors.white.withValues(alpha: 0.5),
      minimumSize: Size(expand ? double.infinity : 0, 44),
      padding: const EdgeInsets.symmetric(horizontal: 16),
      textStyle: Theme.of(
        context,
      ).textTheme.labelLarge?.copyWith(fontSize: 15, fontWeight: FontWeight.w600),
    );
    return i == null
        ? FilledButton(onPressed: onPressed, style: style, child: text)
        : FilledButton.icon(
            onPressed: onPressed,
            style: style,
            icon: Icon(i, size: 18),
            label: text,
          );
  }
}

/// A see-through pill button on teal.
class GlassPillButton extends StatelessWidget {
  const GlassPillButton({
    super.key,
    this.label,
    required this.icon,
    required this.onPressed,
    this.tooltip,
  });

  final String? label;
  final IconData icon;
  final VoidCallback onPressed;
  final String? tooltip;

  @override
  Widget build(BuildContext context) {
    final style = OutlinedButton.styleFrom(
      foregroundColor: Colors.white,
      backgroundColor: Colors.white.withValues(alpha: 0.16),
      side: BorderSide(color: Colors.white.withValues(alpha: 0.3), width: 0.5),
      minimumSize: const Size(44, 44),
      padding: EdgeInsets.symmetric(horizontal: label == null ? 0 : 14),
      textStyle: Theme.of(
        context,
      ).textTheme.labelLarge?.copyWith(fontSize: 15, fontWeight: FontWeight.w600),
    );
    final text = label;
    final button = text == null
        ? OutlinedButton(onPressed: onPressed, style: style, child: Icon(icon, size: 18))
        : OutlinedButton.icon(
            onPressed: onPressed,
            style: style,
            icon: Icon(icon, size: 18),
            label: Text(text),
          );
    final tip = tooltip;
    return tip == null ? button : Tooltip(message: tip, child: button);
  }
}

/// Folder tabs: the picked tab is solid dark teal and joins a 4px teal edge above its page.
class FolderTabs extends StatelessWidget {
  const FolderTabs({
    super.key,
    required this.labels,
    required this.index,
    required this.onSelected,
  });

  final List<String> labels;
  final int index;
  final ValueChanged<int> onSelected;

  @override
  Widget build(BuildContext context) {
    final on = TeacherColors.dark(context) ? SchoolBrand.shade700 : SchoolBrand.shade800;
    // Up to four tabs share the width, so every tab stays in view; more tabs scroll.
    final fits = labels.length <= 4;
    Widget tab(int i) => Semantics(
      selected: i == index,
      button: true,
      child: Material(
        color: i == index ? on : TeacherColors.fill(context),
        borderRadius: const BorderRadius.vertical(top: Radius.circular(14)),
        child: InkWell(
          borderRadius: const BorderRadius.vertical(top: Radius.circular(14)),
          onTap: () => onSelected(i),
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 10),
            child: FittedBox(
              fit: BoxFit.scaleDown,
              child: Text(
                labels[i],
                maxLines: 1,
                style: TextStyle(
                  fontSize: fits ? 14 : 16,
                  fontWeight: FontWeight.w600,
                  color: i == index ? Colors.white : TeacherColors.muted(context),
                ),
              ),
            ),
          ),
        ),
      ),
    );
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        if (fits)
          Row(
            children: [
              for (var i = 0; i < labels.length; i++)
                Expanded(
                  child: Padding(
                    padding: EdgeInsetsDirectional.only(end: i == labels.length - 1 ? 0 : 3),
                    child: tab(i),
                  ),
                ),
            ],
          )
        else
          SingleChildScrollView(
            scrollDirection: Axis.horizontal,
            child: Row(
              children: [
                for (var i = 0; i < labels.length; i++)
                  Padding(padding: const EdgeInsetsDirectional.only(end: 3), child: tab(i)),
              ],
            ),
          ),
        Container(height: 4, color: on),
      ],
    );
  }
}

/// A status as a word on a soft tint ("Taken", "Waiting").
enum StatusTone { good, warn, bad, neutral, gold }

class StatusWord extends StatelessWidget {
  const StatusWord(this.text, {super.key, this.tone = StatusTone.neutral, this.icon});

  final String text;
  final StatusTone tone;
  final IconData? icon;

  @override
  Widget build(BuildContext context) {
    final (bg, fg) = switch (tone) {
      StatusTone.good => (
        TeacherColors.success(context).withValues(alpha: 0.14),
        TeacherColors.success(context),
      ),
      StatusTone.warn => (
        TeacherColors.warning(context).withValues(alpha: 0.16),
        TeacherColors.warning(context),
      ),
      StatusTone.bad => (
        TeacherColors.danger(context).withValues(alpha: 0.12),
        TeacherColors.danger(context),
      ),
      StatusTone.gold => (TeacherColors.warm(context), TeacherColors.onWarm),
      StatusTone.neutral => (TeacherColors.fill(context), TeacherColors.muted(context)),
    };
    final i = icon;
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 4),
      decoration: BoxDecoration(color: bg, borderRadius: BorderRadius.circular(10)),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          if (i != null) ...[Icon(i, size: 13, color: fg), const SizedBox(width: 3)],
          Text(
            text,
            style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w600, color: fg),
          ),
        ],
      ),
    );
  }
}

/// A class badge ("6B") in the class's own brand shade.
class ClassBadge extends StatelessWidget {
  const ClassBadge({super.key, required this.code, required this.color, this.size = 38});

  final String code;
  final Color color;
  final double size;

  @override
  Widget build(BuildContext context) => Container(
    width: size,
    height: size,
    alignment: Alignment.center,
    decoration: BoxDecoration(color: color, borderRadius: BorderRadius.circular(size * 0.3)),
    child: Text(
      code,
      maxLines: 1,
      style: TextStyle(color: Colors.white, fontWeight: FontWeight.w700, fontSize: size * 0.36),
    ),
  );
}

/// Initials in a teal circle, for a person.
class InitialsAvatar extends StatelessWidget {
  const InitialsAvatar({super.key, required this.name, this.size = 32, this.color});

  final String name;
  final double size;
  final Color? color;

  static String initials(String name) {
    final parts = name.trim().split(RegExp(r'\s+')).where((p) => p.isNotEmpty).toList();
    if (parts.isEmpty) return '?';
    final first = parts.first.characters.first;
    final last = parts.length > 1 ? parts.last.characters.first : '';
    return (first + last).toUpperCase();
  }

  @override
  Widget build(BuildContext context) => Container(
    width: size,
    height: size,
    alignment: Alignment.center,
    decoration: BoxDecoration(color: color ?? SchoolBrand.shade700, shape: BoxShape.circle),
    child: Text(
      initials(name),
      style: TextStyle(color: Colors.white, fontWeight: FontWeight.w700, fontSize: size * 0.38),
    ),
  );
}

/// A thin progress bar in the brand colour.
class ThinBar extends StatelessWidget {
  const ThinBar({super.key, required this.value, this.color, this.background, this.height = 5});

  final double value;
  final Color? color;
  final Color? background;
  final double height;

  @override
  Widget build(BuildContext context) => ClipRRect(
    borderRadius: BorderRadius.circular(height),
    child: LinearProgressIndicator(
      value: value.clamp(0.0, 1.0),
      minHeight: height,
      color: color ?? TeacherColors.tint(context),
      backgroundColor: background ?? TeacherColors.fill(context),
    ),
  );
}

/// A calm empty or error line inside a panel.
class PanelNote extends StatelessWidget {
  const PanelNote(this.text, {super.key, this.onRetry, this.retryLabel});

  final String text;
  final VoidCallback? onRetry;
  final String? retryLabel;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.symmetric(vertical: 24, horizontal: 12),
    child: Column(
      children: [
        Text(
          text,
          textAlign: TextAlign.center,
          style: TextStyle(fontSize: 15, color: TeacherColors.muted(context)),
        ),
        if (onRetry != null) TextButton(onPressed: onRetry, child: Text(retryLabel ?? '')),
      ],
    ),
  );
}

/// Asks before deleting; true when the person confirmed.
Future<bool> confirmDelete(BuildContext context, AppStrings s, String question) async {
  final ok = await showDialog<bool>(
    context: context,
    builder: (context) => AlertDialog(
      content: Text(question),
      actions: [
        TextButton(
          onPressed: () => Navigator.of(context).pop(false),
          child: Text(s.t('teacher.cancel')),
        ),
        TextButton(
          onPressed: () => Navigator.of(context).pop(true),
          style: TextButton.styleFrom(foregroundColor: TeacherColors.danger(context)),
          child: Text(s.t('teacher.delete')),
        ),
      ],
    ),
  );
  return ok == true;
}
