import 'dart:ui' show ImageFilter;

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/theme/tokens.dart';
import '../../l10n/strings.dart';
import '../communication/messages_screen.dart';
import '../student/student_ui.dart';
import 'parent_portal_providers.dart';

/// Shared look of the Parent app's tabs (owner, 26 Dec 2026): a still teal top with a faint
/// Munaxa M, the child's name with a menu, the bell, a large white title and a status chip; a
/// light panel with a grabber slides up over it. The profile lives in the You tab.

/// The deep brand teal of the lead cards and the picked folder tab.
abstract final class ParentTeal {
  static const deep = Color(0xFF063F47);
  static const mid = Color(0xFF0B5A65);
  static const darkDeep = Color(0xFF06353C);
  static const darkMid = Color(0xFF0E5965);
  static const darkTab = Color(0xFF0E6470);

  static LinearGradient gradient(BuildContext context) {
    final dark = Theme.of(context).brightness == Brightness.dark;
    return LinearGradient(
      begin: AlignmentDirectional.topStart.resolve(Directionality.of(context)),
      end: AlignmentDirectional.bottomEnd.resolve(Directionality.of(context)),
      colors: dark ? const [darkMid, darkDeep] : const [mid, deep],
    );
  }

  static Color tab(BuildContext context) =>
      Theme.of(context).brightness == Brightness.dark ? darkTab : deep;
}

/// The child's first name in the app's language.
String childFirstName(WidgetRef ref, {String fallback = ''}) {
  final s = ref.watch(stringsProvider);
  final id = ref.watch(selectedChildIdProvider);
  final children = ref.watch(childrenProvider).valueOrNull ?? const [];
  final child = children.where((c) => c.studentId == id).firstOrNull;
  if (child == null) return fallback;
  return s.lang == 'ar' ? child.firstNameAr : child.firstNameEn;
}

/// A Parent tab: the teal top stays still and the panel slides over it. [childMenu] puts the
/// child's name with a menu at the start of the bar (when there are two or more children);
/// [titleMenu] makes the large title itself open the menu (Home).
class ParentTealPage extends ConsumerStatefulWidget {
  const ParentTealPage({
    super.key,
    required this.title,
    required this.slivers,
    required this.onRefresh,
    this.eyebrow,
    this.chip,
    this.childMenu = true,
    this.titleMenu = false,
    this.bell = true,
  });

  final String title;
  final String? eyebrow;
  final Widget? chip;
  final List<Widget> slivers;
  final Future<void> Function() onRefresh;
  final bool childMenu;
  final bool titleMenu;
  final bool bell;

  @override
  ConsumerState<ParentTealPage> createState() => _ParentTealPageState();
}

class _ParentTealPageState extends ConsumerState<ParentTealPage> {
  static const _bar = 56.0;
  final _scrolled = ValueNotifier<bool>(false);
  // True once the panel has moved at all: the title's menu stops taking taps.
  final _moved = ValueNotifier<bool>(false);

  @override
  void dispose() {
    _scrolled.dispose();
    _moved.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final safeTop = MediaQuery.paddingOf(context).top;
    final bottom = MediaQuery.paddingOf(context).bottom;
    final children = ref.watch(childrenProvider).valueOrNull ?? const [];
    final canSwitch = children.length > 1;
    final small = widget.eyebrow;
    final chip = widget.chip;
    final heroContent = (small != null ? 22.0 : 0) + 44 + (chip != null ? 46 : 0) + 24;
    final panelTop = safeTop + _bar + heroContent - 8;
    final topHeight = panelTop + 60;
    const white = Colors.white;

    final glass = theme.copyWith(
      iconTheme: theme.iconTheme.copyWith(color: white),
      iconButtonTheme: IconButtonThemeData(
        style: IconButton.styleFrom(
          foregroundColor: white,
          backgroundColor: white.withValues(alpha: 0.16),
          fixedSize: const Size(44, 44),
          shape: CircleBorder(side: BorderSide(color: white.withValues(alpha: 0.3), width: 0.5)),
        ),
      ),
    );

    final title = Text(
      widget.title,
      maxLines: 1,
      overflow: TextOverflow.ellipsis,
      style: theme.textTheme.headlineLarge?.copyWith(color: white, fontWeight: FontWeight.w700),
    );

    return ColoredBox(
      color: studentPageColor(context),
      child: Stack(
        children: [
          Positioned(top: 0, left: 0, right: 0, child: StudentTealTop(height: topHeight)),
          PositionedDirectional(
            top: safeTop + _bar,
            start: AppSpace.screen + 4,
            end: AppSpace.screen,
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
                  child: widget.titleMenu && canSwitch
                      ? ChildMenuButton(
                          child: Row(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              Flexible(child: title),
                              const SizedBox(width: 6),
                              const _MenuChevron(size: 26),
                            ],
                          ),
                        )
                      : title,
                ),
                if (chip != null) ...[const SizedBox(height: 10), chip],
              ],
            ),
          ),
          NotificationListener<ScrollUpdateNotification>(
            onNotification: (n) {
              if (n.depth == 0) {
                _scrolled.value = n.metrics.pixels > heroContent - 30;
                _moved.value = n.metrics.pixels > 8;
              }
              return false;
            },
            child: RefreshIndicator.adaptive(
              onRefresh: widget.onRefresh,
              edgeOffset: safeTop + _bar,
              child: CustomScrollView(
                slivers: [
                  SliverToBoxAdapter(child: SizedBox(height: panelTop)),
                  DecoratedSliver(
                    decoration: BoxDecoration(
                      color: studentPageColor(context),
                      borderRadius: const BorderRadius.vertical(top: Radius.circular(28)),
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
                                color: theme.colorScheme.outline.withValues(alpha: 0.45),
                                borderRadius: BorderRadius.circular(3),
                              ),
                            ),
                          ),
                        ),
                        ...widget.slivers,
                        SliverToBoxAdapter(child: SizedBox(height: bottom + AppSpace.xxl + 72)),
                      ],
                    ),
                  ),
                ],
              ),
            ),
          ),
          // The scroll view covers the still title, so the title's menu gets its own tap layer
          // on top: an invisible copy of the title row, live only while the panel is at rest.
          if (widget.titleMenu && canSwitch)
            PositionedDirectional(
              top: safeTop + _bar + (small != null ? 22 : 0),
              start: AppSpace.screen + 4,
              end: AppSpace.screen,
              child: ValueListenableBuilder<bool>(
                valueListenable: _moved,
                builder: (context, moved, _) => IgnorePointer(
                  ignoring: moved,
                  child: Align(
                    alignment: AlignmentDirectional.centerStart,
                    child: ChildMenuButton(
                      child: Opacity(
                        opacity: 0,
                        child: Row(
                          mainAxisSize: MainAxisSize.min,
                          children: [Flexible(child: title), const SizedBox(width: 6), const _MenuChevron(size: 26)],
                        ),
                      ),
                    ),
                  ),
                ),
              ),
            ),
          Positioned(
            top: 0,
            left: 0,
            right: 0,
            height: safeTop + _bar,
            child: ClipRect(
              child: Stack(
                children: [
                  Positioned(top: 0, left: 0, right: 0, child: StudentTealTop(height: topHeight)),
                  Positioned.fill(
                    top: safeTop,
                    child: Padding(
                      padding: const EdgeInsetsDirectional.fromSTEB(AppSpace.screen, 0, AppSpace.md, 0),
                      child: Row(
                        children: [
                          Expanded(
                            child: ValueListenableBuilder<bool>(
                              valueListenable: _scrolled,
                              builder: (context, scrolled, _) {
                                final small = Text(
                                  widget.title,
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                  style: theme.textTheme.titleMedium?.copyWith(
                                    color: white,
                                    fontWeight: FontWeight.w600,
                                  ),
                                );
                                // Children are switched on Home only; other tabs just name the child.
                                final menu = widget.childMenu && canSwitch && !widget.titleMenu
                                    ? const _ChildNameLabel()
                                    : null;
                                return Stack(
                                  alignment: AlignmentDirectional.centerStart,
                                  children: [
                                    if (menu != null)
                                      AnimatedOpacity(
                                        opacity: scrolled ? 0 : 1,
                                        duration: const Duration(milliseconds: 180),
                                        child: IgnorePointer(ignoring: scrolled, child: menu),
                                      ),
                                    AnimatedOpacity(
                                      opacity: scrolled ? 1 : 0,
                                      duration: const Duration(milliseconds: 180),
                                      child: small,
                                    ),
                                  ],
                                );
                              },
                            ),
                          ),
                          if (widget.bell) Theme(data: glass, child: const MessagesBellButton()),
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

class _MenuChevron extends StatelessWidget {
  const _MenuChevron({required this.size});

  final double size;

  @override
  Widget build(BuildContext context) {
    return Container(
      width: size,
      height: size,
      decoration: BoxDecoration(
        color: Colors.white.withValues(alpha: 0.16),
        shape: BoxShape.circle,
      ),
      child: Icon(Icons.keyboard_arrow_down_rounded, size: size * 0.75, color: Colors.white),
    );
  }
}

class _ChildNameLabel extends ConsumerWidget {
  const _ChildNameLabel();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        Text(
          childFirstName(ref),
          style: Theme.of(context).textTheme.titleMedium?.copyWith(
            color: Colors.white.withValues(alpha: 0.92),
            fontWeight: FontWeight.w600,
          ),
        ),
      ],
    );
  }
}

/// Opens the pull-down list of the parent's children; picking one switches every tab.
class ChildMenuButton extends ConsumerWidget {
  const ChildMenuButton({super.key, required this.child});

  final Widget child;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(stringsProvider);
    final children = ref.watch(childrenProvider).valueOrNull ?? const [];
    final selected = ref.watch(selectedChildIdProvider);
    final accent = studentAccent(context);
    return PopupMenuButton<String>(
      tooltip: s.t('parent.switchChild'),
      position: PopupMenuPosition.under,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(18)),
      onSelected: (id) => ref.read(selectedChildIdProvider.notifier).state = id,
      itemBuilder: (_) => [
        for (final c in children)
          PopupMenuItem(
            value: c.studentId,
            child: Row(
              children: [
                ChildAvatar(name: s.lang == 'ar' ? c.firstNameAr : c.firstNameEn, size: 32),
                const SizedBox(width: AppSpace.md),
                Expanded(
                  child: Text(
                    s.lang == 'ar'
                        ? '${c.firstNameAr} ${c.lastNameAr}'
                        : '${c.firstNameEn} ${c.lastNameEn}',
                  ),
                ),
                if (c.studentId == selected) Icon(Icons.check_rounded, color: accent),
              ],
            ),
          ),
      ],
      child: child,
    );
  }
}

/// A round initial for a child or a person.
class ChildAvatar extends StatelessWidget {
  const ChildAvatar({super.key, required this.name, this.size = 34});

  final String name;
  final double size;

  @override
  Widget build(BuildContext context) {
    final letter = name.trim().isEmpty ? '?' : name.trim().characters.first.toUpperCase();
    return Container(
      width: size,
      height: size,
      alignment: Alignment.center,
      decoration: const BoxDecoration(color: ParentTeal.mid, shape: BoxShape.circle),
      child: Text(
        letter,
        style: TextStyle(color: Colors.white, fontWeight: FontWeight.w700, fontSize: size * 0.4),
      ),
    );
  }
}

/// One Health-style tile: a coloured icon and label at the top, the big value at the foot.
class ParentTile extends StatelessWidget {
  const ParentTile({
    super.key,
    required this.icon,
    required this.color,
    required this.label,
    required this.value,
    this.unit,
    this.note,
    this.onTap,
  });

  final IconData icon;
  final Color color;
  final String label;
  final String value;
  final String? unit;
  final String? note;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final colors = theme.colorScheme;
    return Material(
      color: studentPanelColor(context),
      borderRadius: BorderRadius.circular(18),
      clipBehavior: Clip.antiAlias,
      child: InkWell(
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.fromLTRB(14, 12, 10, 14),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  Icon(icon, size: 18, color: color),
                  const SizedBox(width: 6),
                  Expanded(
                    child: Text(
                      label,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: theme.textTheme.titleSmall?.copyWith(color: color, fontWeight: FontWeight.w600),
                    ),
                  ),
                  if (onTap != null) Icon(Icons.chevron_right_rounded, size: 18, color: colors.outline),
                ],
              ),
              const SizedBox(height: AppSpace.lg),
              Text.rich(
                TextSpan(
                  children: [
                    TextSpan(text: value),
                    if (unit != null)
                      TextSpan(
                        text: ' $unit',
                        style: theme.textTheme.titleSmall?.copyWith(color: colors.onSurfaceVariant),
                      ),
                  ],
                ),
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: theme.textTheme.headlineSmall?.copyWith(fontWeight: FontWeight.w700),
              ),
              if (note != null)
                Text(
                  note!,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: theme.textTheme.bodySmall?.copyWith(color: colors.onSurfaceVariant),
                ),
            ],
          ),
        ),
      ),
    );
  }
}

/// Two tiles per row.
class ParentTileGrid extends StatelessWidget {
  const ParentTileGrid({super.key, required this.children});

  final List<Widget> children;

  @override
  Widget build(BuildContext context) {
    final rows = <Widget>[];
    for (var i = 0; i < children.length; i += 2) {
      rows.add(
        IntrinsicHeight(
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Expanded(child: children[i]),
              const SizedBox(width: 10),
              Expanded(child: i + 1 < children.length ? children[i + 1] : const SizedBox()),
            ],
          ),
        ),
      );
      if (i + 2 < children.length) rows.add(const SizedBox(height: 10));
    }
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: AppSpace.lg),
      child: Column(children: rows),
    );
  }
}

/// A quick action card: teal with a white + for "ask" actions, a light card otherwise.
class ParentQuickAction extends StatelessWidget {
  const ParentQuickAction({
    super.key,
    required this.icon,
    required this.title,
    required this.subtitle,
    required this.onTap,
    this.ask = true,
  });

  final IconData icon;
  final String title;
  final String subtitle;
  final VoidCallback? onTap;
  final bool ask;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final colors = theme.colorScheme;
    final fg = ask ? Colors.white : colors.onSurface;
    final sub = ask ? Colors.white.withValues(alpha: 0.8) : colors.onSurfaceVariant;
    return Semantics(
      button: true,
      child: Material(
        color: ask ? Colors.transparent : studentPanelColor(context),
        borderRadius: BorderRadius.circular(20),
        clipBehavior: Clip.antiAlias,
        child: Ink(
          decoration: ask ? BoxDecoration(gradient: ParentTeal.gradient(context)) : null,
          child: InkWell(
            onTap: onTap,
            child: Padding(
              padding: const EdgeInsets.all(14),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Container(
                        width: 36,
                        height: 36,
                        decoration: BoxDecoration(
                          color: ask ? Colors.white.withValues(alpha: 0.14) : colors.surfaceContainerHighest,
                          borderRadius: BorderRadius.circular(11),
                        ),
                        child: Icon(icon, size: 20, color: ask ? Colors.white : studentAccent(context)),
                      ),
                      const Spacer(),
                      Container(
                        width: 26,
                        height: 26,
                        decoration: BoxDecoration(
                          color: ask ? Colors.white : colors.surfaceContainerHighest,
                          shape: BoxShape.circle,
                        ),
                        child: Icon(
                          ask ? Icons.add_rounded : Icons.chevron_right_rounded,
                          size: 17,
                          color: ask ? ParentTeal.deep : colors.onSurfaceVariant,
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: AppSpace.lg),
                  Text(title, style: theme.textTheme.titleSmall?.copyWith(color: fg, fontWeight: FontWeight.w600)),
                  const SizedBox(height: 2),
                  Text(
                    subtitle,
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                    style: theme.textTheme.bodySmall?.copyWith(color: sub),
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

/// The one dark teal card of a tab: a label, a big figure, a line, and a white button.
class ParentLeadCard extends StatelessWidget {
  const ParentLeadCard({
    super.key,
    required this.label,
    required this.value,
    this.unit,
    this.note,
    this.action,
    this.actionIcon,
    this.onAction,
  });

  final String label;
  final String value;
  final String? unit;
  final String? note;
  final String? action;
  final IconData? actionIcon;
  final VoidCallback? onAction;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    const white = Colors.white;
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: AppSpace.lg),
      child: DecoratedBox(
        decoration: BoxDecoration(
          gradient: ParentTeal.gradient(context),
          borderRadius: BorderRadius.circular(22),
        ),
        child: Padding(
          padding: const EdgeInsets.all(18),
          child: Row(
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      label,
                      style: theme.textTheme.titleSmall?.copyWith(
                        color: white.withValues(alpha: 0.85),
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                    Text.rich(
                      TextSpan(
                        children: [
                          TextSpan(text: value),
                          if (unit != null)
                            TextSpan(text: unit, style: theme.textTheme.headlineSmall?.copyWith(color: white)),
                        ],
                      ),
                      style: theme.textTheme.displaySmall?.copyWith(color: white, fontWeight: FontWeight.w700),
                    ),
                    if (note != null)
                      Text(
                        note!,
                        style: theme.textTheme.bodyMedium?.copyWith(color: white.withValues(alpha: 0.8)),
                      ),
                  ],
                ),
              ),
              if (action != null)
                FilledButton.icon(
                  onPressed: onAction,
                  style: FilledButton.styleFrom(
                    backgroundColor: white,
                    foregroundColor: ParentTeal.deep,
                    textStyle: theme.textTheme.titleSmall?.copyWith(fontWeight: FontWeight.w600),
                  ),
                  icon: actionIcon == null ? const SizedBox.shrink() : Icon(actionIcon, size: 18),
                  label: Text(action!),
                ),
            ],
          ),
        ),
      ),
    );
  }
}

/// Folder tabs: the picked tab is solid teal and joins the teal edge of its panel.
class ParentFolderTabs extends StatelessWidget {
  const ParentFolderTabs({
    super.key,
    required this.labels,
    required this.index,
    required this.onSelect,
  });

  final List<String> labels;
  final int index;
  final ValueChanged<int> onSelect;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final colors = theme.colorScheme;
    final teal = ParentTeal.tab(context);
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: AppSpace.lg),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          SingleChildScrollView(
            scrollDirection: Axis.horizontal,
            child: Row(
              children: [
                for (var i = 0; i < labels.length; i++) ...[
                  if (i > 0) const SizedBox(width: 4),
                  Semantics(
                    selected: i == index,
                    button: true,
                    child: Material(
                      color: i == index ? teal : colors.surfaceContainerHighest,
                      borderRadius: const BorderRadius.vertical(top: Radius.circular(14)),
                      child: InkWell(
                        onTap: () => onSelect(i),
                        borderRadius: const BorderRadius.vertical(top: Radius.circular(14)),
                        child: Padding(
                          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
                          child: Text(
                            labels[i],
                            style: theme.textTheme.titleMedium?.copyWith(
                              fontWeight: FontWeight.w600,
                              color: i == index ? Colors.white : colors.onSurfaceVariant,
                            ),
                          ),
                        ),
                      ),
                    ),
                  ),
                ],
              ],
            ),
          ),
          Container(height: 4, color: teal),
        ],
      ),
    );
  }
}

/// A status as a word in a soft capsule: waiting (warm), done (green), or quiet.
class ParentStatusWord extends StatelessWidget {
  const ParentStatusWord({super.key, required this.text, required this.tone});

  final String text;
  final StatusTone tone;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final colors = theme.colorScheme;
    final dark = theme.brightness == Brightness.dark;
    final (bg, fg) = switch (tone) {
      StatusTone.waiting => (StudentWarm.dark.withValues(alpha: dark ? 0.22 : 0.35), StudentWarm.text(context)),
      StatusTone.done => (
        const Color(0xFF34C759).withValues(alpha: 0.16),
        dark ? const Color(0xFF30D158) : const Color(0xFF1E7A35),
      ),
      StatusTone.quiet => (colors.surfaceContainerHighest, colors.onSurfaceVariant),
    };
    return DecoratedBox(
      decoration: BoxDecoration(color: bg, borderRadius: BorderRadius.circular(10)),
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
        child: Text(text, style: theme.textTheme.labelMedium?.copyWith(color: fg, fontWeight: FontWeight.w600)),
      ),
    );
  }
}

enum StatusTone { waiting, done, quiet }

/// One row in a grouped panel: a small coloured square icon, a title and line, and an end.
class ParentRow extends StatelessWidget {
  const ParentRow({
    super.key,
    required this.title,
    this.subtitle,
    this.icon,
    this.iconColor,
    this.leading,
    this.trailing,
    this.onTap,
    this.chevron = true,
  });

  final String title;
  final String? subtitle;
  final IconData? icon;
  final Color? iconColor;
  final Widget? leading;
  final Widget? trailing;
  final VoidCallback? onTap;
  final bool chevron;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final colors = theme.colorScheme;
    final lead = leading ??
        (icon == null
            ? null
            : Container(
                width: 30,
                height: 30,
                decoration: BoxDecoration(
                  color: iconColor ?? studentAccent(context),
                  borderRadius: BorderRadius.circular(8),
                ),
                child: Icon(icon, size: 18, color: Colors.white),
              ));
    return InkWell(
      onTap: onTap,
      child: ConstrainedBox(
        constraints: const BoxConstraints(minHeight: 52),
        child: Padding(
          padding: const EdgeInsetsDirectional.fromSTEB(AppSpace.lg, 10, AppSpace.md, 10),
          child: Row(
            children: [
              if (lead != null) ...[lead, const SizedBox(width: AppSpace.md)],
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(title, style: theme.textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w600)),
                    if (subtitle != null)
                      Text(
                        subtitle!,
                        style: theme.textTheme.bodyMedium?.copyWith(color: colors.onSurfaceVariant),
                      ),
                  ],
                ),
              ),
              if (trailing != null) ...[const SizedBox(width: AppSpace.sm), trailing!],
              if (onTap != null && chevron) Icon(Icons.chevron_right_rounded, color: colors.outline),
            ],
          ),
        ),
      ),
    );
  }
}

/// The Parent app's five tabs in a floating frosted capsule.
class ParentGlassTabBar extends StatelessWidget {
  const ParentGlassTabBar({super.key, required this.index, required this.onSelect, required this.items});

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
      padding: EdgeInsets.fromLTRB(AppSpace.lg, AppSpace.sm, AppSpace.lg, bottom > 0 ? bottom : AppSpace.md),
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
                color: (dark ? colors.surfaceContainerHigh : colors.surface).withValues(alpha: 0.82),
                borderRadius: BorderRadius.circular(999),
                border: Border.all(color: colors.outlineVariant.withValues(alpha: 0.6)),
              ),
              child: SizedBox(
                height: 64,
                child: Row(
                  children: [
                    for (var i = 0; i < items.length; i++)
                      Expanded(
                        child: _TabButton(item: items[i], selected: i == index, onTap: () => onSelect(i)),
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
                duration: MediaQuery.disableAnimationsOf(context) ? Duration.zero : const Duration(milliseconds: 220),
                padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 3),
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
                style: theme.textTheme.labelSmall?.copyWith(color: color, fontWeight: FontWeight.w600),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
