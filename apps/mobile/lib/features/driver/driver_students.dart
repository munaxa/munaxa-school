import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../data/bus/bus_api.dart';
import '../../l10n/strings.dart';
import 'driver_marks_controller.dart';
import 'driver_ui.dart';

/// The student list on the Trip tab (owner, 26 Dec 2026): the next stop's children always on
/// top as big tiles with one button for all of them; tap a name only for a child who did not
/// come (or, at a drop-off, who stays on). Never locked while the bus moves.

/// What the card on top asks for now.
enum StageKind { pickup, schoolBoarding, dropoff, schoolDropoff, stillOn, done, empty }

class Stage {
  const Stage({
    required this.kind,
    this.riders = const [],
    this.stopKey,
    this.stopName,
    this.stop,
    this.stopIndex = 0,
    this.stopCount = 0,
    this.time,
  });

  final StageKind kind;

  /// The children the card shows (greyed ones are not riding today).
  final List<Rider> riders;
  final String? stopKey;
  final String? stopName;

  /// The stop itself (a shared stop, or a child's home).
  final BusStopInfo? stop;
  final int stopIndex;
  final int stopCount;
  final String? time;

  /// Got on for pickups, got off for drop-offs.
  MarkKind get kindAll => switch (kind) {
    StageKind.pickup || StageKind.schoolBoarding => MarkKind.on,
    _ => MarkKind.off,
  };
}

String stopKeyOf(Rider r) => r.stopId ?? '-';

/// Children grouped by stop in driving order (children with no stop last).
List<List<Rider>> _byStop(Iterable<Rider> riders, {required bool reversed}) {
  final groups = <String, List<Rider>>{};
  for (final r in riders) {
    (groups[stopKeyOf(r)] ??= []).add(r);
  }
  int seq(List<Rider> g) => g.first.stop?.sequence ?? -1;
  final list = groups.values.toList()
    ..sort((a, b) {
      final noA = a.first.stop == null, noB = b.first.stop == null;
      if (noA != noB) return noA ? 1 : -1;
      return reversed ? seq(b).compareTo(seq(a)) : seq(a).compareTo(seq(b));
    });
  return list;
}

/// The card to show for [riders] on trip [round] (0 morning, 1/2 afternoon). [passed] holds the
/// drop-off stops already done, so a child who stayed on does not hold the list at that stop.
Stage riderStage(List<Rider> riders, int? round, Set<String> passed) {
  if (riders.isEmpty) return const Stage(kind: StageKind.empty);
  final riding = riders.where((r) => !r.notRiding).toList();
  final morning = (round ?? 0) == 0;
  final allStops = _byStop(riders, reversed: !morning);
  int indexOf(String key) => allStops.indexWhere((g) => stopKeyOf(g.first) == key) + 1;

  if (morning) {
    final waiting = _byStop(riding.where((r) => r.status == RiderStatus.waiting), reversed: false);
    if (waiting.isNotEmpty) {
      final g = waiting.first;
      final key = stopKeyOf(g.first);
      return Stage(
        kind: StageKind.pickup,
        // The children not riding today at this stop stay in view, greyed.
        riders: [...g, ...riders.where((r) => r.notRiding && stopKeyOf(r) == key)],
        stopKey: key,
        stopName: g.first.stop?.name,
        stop: g.first.stop,
        stopIndex: indexOf(key),
        stopCount: allStops.length,
        time: g.first.stop?.pickupTime,
      );
    }
    final on = riding.where((r) => r.status == RiderStatus.on).toList();
    if (on.isNotEmpty) return Stage(kind: StageKind.schoolDropoff, riders: on);
    return const Stage(kind: StageKind.done);
  }

  final waiting = riding.where((r) => r.status == RiderStatus.waiting).toList();
  if (waiting.isNotEmpty) {
    return Stage(
      kind: StageKind.schoolBoarding,
      riders: [...waiting, ...riders.where((r) => r.notRiding)],
    );
  }
  final on = riding.where((r) => r.status == RiderStatus.on);
  final next = _byStop(on.where((r) => !passed.contains(stopKeyOf(r))), reversed: true);
  if (next.isNotEmpty) {
    final g = next.first;
    final key = stopKeyOf(g.first);
    return Stage(
      kind: StageKind.dropoff,
      riders: g,
      stopKey: key,
      stopName: g.first.stop?.name,
      stop: g.first.stop,
      stopIndex: indexOf(key),
      stopCount: allStops.length,
    );
  }
  if (on.isNotEmpty) return Stage(kind: StageKind.stillOn, riders: on.toList());
  return const Stage(kind: StageKind.done);
}

/// A stop as the driver reads it: its name, or "Lina's home" for a child picked up at home.
String stopLabel(AppStrings s, BusStopInfo stop) =>
    stop.home ? s.f('driver.homeOf', {'name': stop.homeOf(s.lang) ?? ''}) : stop.name;

/// The stops still ahead on this trip, in driving order, for directions: the morning's pickups
/// not done yet; in the afternoon every child's stop while still at school, then the drop-offs
/// of the children still on the bus (minus the stops in [passed]).
List<BusStopInfo> stopsAhead(List<Rider> riders, int? round, Set<String> passed) {
  final riding = riders.where((r) => !r.notRiding && r.stop != null);
  final morning = (round ?? 0) == 0;
  final Iterable<Rider> ahead;
  if (morning) {
    ahead = riding.where((r) => r.status == RiderStatus.waiting);
  } else if (riding.any((r) => r.status == RiderStatus.waiting)) {
    ahead = riding.where((r) => r.status != RiderStatus.notHere);
  } else {
    ahead = riding.where((r) => r.status == RiderStatus.on && !passed.contains(stopKeyOf(r)));
  }
  return [for (final g in _byStop(ahead, reversed: !morning)) g.first.stop!];
}

/// How many children are on the bus, and how many ride this trip.
({int on, int of}) busCount(List<Rider> riders) {
  final riding = riders.where((r) => !r.notRiding);
  return (on: riding.where((r) => r.status == RiderStatus.on).length, of: riding.length);
}

String _initials(Rider r, String lang) {
  final f = r.firstName(lang),
      l = lang == 'ar' && r.lastNameAr.isNotEmpty ? r.lastNameAr : r.lastNameEn;
  return '${f.isEmpty ? '' : f.characters.first}${l.isEmpty ? '' : l.characters.first}'
      .toUpperCase();
}

const _avatarColours = [
  Color(0xFF2F6F7E),
  Color(0xFF4B5BA8),
  Color(0xFF8A5A2B),
  Color(0xFF7A3E8E),
  Color(0xFF2E7D4F),
  Color(0xFFA0453A),
];

Color _avatar(Rider r) => _avatarColours[r.studentId.hashCode.abs() % _avatarColours.length];

/// The card on top: the stop, its children as big tiles, and one big button.
class DriverStopCard extends ConsumerStatefulWidget {
  const DriverStopCard({super.key, required this.round});

  final int? round;

  @override
  ConsumerState<DriverStopCard> createState() => _DriverStopCardState();
}

class _DriverStopCardState extends ConsumerState<DriverStopCard> {
  /// Children tapped on this card (not here, or stays on).
  final Set<String> _tapped = {};
  final Set<String> _passed = {};
  String? _stageId;

  @override
  Widget build(BuildContext context) {
    final s = ref.watch(stringsProvider);
    final marks = ref.watch(driverMarksProvider);
    final stage = riderStage(marks.riders, widget.round ?? marks.tripRound, _passed);
    final id = '${stage.kind}:${stage.stopKey}:${stage.riders.length}';
    if (id != _stageId) {
      _stageId = id;
      _tapped
        ..clear()
        // Afternoon at school: a child a teacher marked absent starts as Not here.
        ..addAll([
          if (stage.kind == StageKind.schoolBoarding)
            for (final r in stage.riders)
              if (r.absentToday && !r.notRiding) r.studentId,
        ]);
    }
    final theme = Theme.of(context);
    final white = Colors.white;
    final lang = s.lang;

    if (stage.kind == StageKind.empty) {
      return _plainCard(context, s.t('students.noChildren'));
    }
    if (stage.kind == StageKind.done) {
      return DriverLeadCard(
        eyebrow: s.t('students.everyone'),
        title: s.t('students.allDone'),
        line: s.t('students.allDoneLine'),
        button: _undo(s, marks),
      );
    }

    final tappable = stage.kind != StageKind.schoolDropoff && stage.kind != StageKind.stillOn;
    final active = stage.riders.where((r) => !r.notRiding).toList();
    final going = active.where((r) => !_tapped.contains(r.studentId)).toList();
    final tappedNames = active
        .where((r) => _tapped.contains(r.studentId))
        .map((r) => r.firstName(lang))
        .join(', ');
    final pickup = stage.kindAll == MarkKind.on;

    final eyebrow = switch (stage.kind) {
      StageKind.pickup || StageKind.dropoff => [
        if (stage.stop != null)
          s.f('students.nextStop', {'i': '${stage.stopIndex}', 'n': '${stage.stopCount}'}),
        if (stage.time != null) stage.time!,
      ].join(' · '),
      StageKind.schoolBoarding => s.t('students.atSchool'),
      StageKind.schoolDropoff => s.t('students.lastStop'),
      _ => s.t('students.everyone'),
    };
    final title = switch (stage.kind) {
      StageKind.pickup || StageKind.dropoff =>
        stage.stop == null ? s.t('students.otherChildren') : stopLabel(s, stage.stop!),
      StageKind.schoolBoarding => s.f('students.rideToday', {'n': '${active.length}'}),
      StageKind.schoolDropoff => s.t('students.atSchool'),
      _ => s.t('students.stillOn'),
    };
    final label = pickup
        ? (going.isEmpty
              ? s.t('students.noneGotOn')
              : tappedNames.isEmpty
              ? s.f('students.allGotOn', {'n': '${going.length}'})
              : s.f('students.someGotOn', {'n': '${going.length}', 'names': tappedNames}))
        : (tappedNames.isEmpty
              ? s.f('students.allGotOff', {'n': '${going.length}'})
              : s.f('students.someGotOff', {'n': '${going.length}', 'names': tappedNames}));
    final absent = stage.kind == StageKind.schoolBoarding
        ? active.where((r) => r.absentToday).map((r) => r.firstName(lang)).join(', ')
        : '';

    void press() {
      final kinds = <String, MarkKind>{
        for (final r in going) r.studentId: stage.kindAll,
        if (pickup)
          for (final r in active)
            if (_tapped.contains(r.studentId)) r.studentId: MarkKind.notHere,
      };
      if (stage.kind == StageKind.dropoff && stage.stopKey != null) {
        setState(() => _passed.add(stage.stopKey!));
      }
      ref.read(driverMarksProvider.notifier).mark(kinds);
    }

    return DecoratedBox(
      decoration: BoxDecoration(
        gradient: DriverColors.lead(context),
        borderRadius: BorderRadius.circular(24),
      ),
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            if (eyebrow.isNotEmpty)
              Text(
                eyebrow,
                style: theme.textTheme.labelLarge?.copyWith(color: white.withValues(alpha: 0.85)),
              ),
            const SizedBox(height: 2),
            Text(
              title,
              style: theme.textTheme.headlineSmall?.copyWith(
                color: white,
                fontWeight: FontWeight.w700,
              ),
            ),
            if (!tappable)
              Text(
                s.f('students.childrenOnBus', {'n': '${active.length}'}),
                style: theme.textTheme.bodyMedium?.copyWith(color: white.withValues(alpha: 0.85)),
              ),
            const SizedBox(height: 12),
            if (tappable)
              for (final r in stage.riders) ...[
                _RiderTile(
                  rider: r,
                  lang: lang,
                  tapped: _tapped.contains(r.studentId),
                  tappedLabel: pickup ? s.t('students.notHere') : s.t('students.staysOn'),
                  notRidingLabel: s.t('students.notRiding'),
                  onTap: r.notRiding
                      ? null
                      : () => setState(() {
                          if (!_tapped.remove(r.studentId)) _tapped.add(r.studentId);
                        }),
                ),
                const SizedBox(height: 8),
              ],
            const SizedBox(height: 4),
            DriverBigButton(
              label: label,
              icon: Icons.check_rounded,
              background: DriverColors.dark(context) ? const Color(0xFFEEF4F4) : white,
              foreground: DriverColors.deep,
              onPressed: (pickup || going.isNotEmpty) ? press : null,
            ),
            if (tappable) ...[
              const SizedBox(height: 8),
              Text(
                pickup ? s.t('students.tapNotHere') : s.t('students.tapStays'),
                textAlign: TextAlign.center,
                style: theme.textTheme.bodySmall?.copyWith(color: white.withValues(alpha: 0.75)),
              ),
            ],
            if (absent.isNotEmpty) ...[
              const SizedBox(height: 4),
              Text(
                s.f('students.absentHint', {'names': absent}),
                textAlign: TextAlign.center,
                style: theme.textTheme.bodySmall?.copyWith(color: white.withValues(alpha: 0.75)),
              ),
            ],
            if (marks.lastBatch.isNotEmpty) _undo(s, marks)!,
          ],
        ),
      ),
    );
  }

  Widget? _undo(AppStrings s, DriverMarksState marks) {
    if (marks.lastBatch.isEmpty) return null;
    return Align(
      child: TextButton.icon(
        style: TextButton.styleFrom(foregroundColor: Colors.white),
        onPressed: () {
          setState(() => _passed.removeWhere((_) => true));
          ref.read(driverMarksProvider.notifier).undoLast();
        },
        icon: const Icon(Icons.undo_rounded),
        label: Text(s.t('students.undo')),
      ),
    );
  }

  Widget _plainCard(BuildContext context, String text) {
    final theme = Theme.of(context);
    return Material(
      color: DriverColors.card(context),
      borderRadius: BorderRadius.circular(18),
      child: Padding(
        padding: const EdgeInsets.all(18),
        child: Text(text, style: theme.textTheme.bodyLarge),
      ),
    );
  }
}

/// One big child tile on the teal card.
class _RiderTile extends StatelessWidget {
  const _RiderTile({
    required this.rider,
    required this.lang,
    required this.tapped,
    required this.tappedLabel,
    required this.notRidingLabel,
    this.onTap,
  });

  final Rider rider;
  final String lang;
  final bool tapped;
  final String tappedLabel;
  final String notRidingLabel;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final faded = tapped || rider.notRiding;
    final badge = rider.notRiding ? notRidingLabel : (tapped ? tappedLabel : null);
    return Semantics(
      button: onTap != null,
      selected: tapped,
      child: Material(
        color: Colors.white.withValues(alpha: faded ? 0.05 : 0.12),
        borderRadius: BorderRadius.circular(16),
        child: InkWell(
          borderRadius: BorderRadius.circular(16),
          onTap: onTap,
          child: Container(
            height: 60,
            padding: const EdgeInsets.symmetric(horizontal: 12),
            decoration: BoxDecoration(
              borderRadius: BorderRadius.circular(16),
              border: Border.all(color: Colors.white.withValues(alpha: faded ? 0.1 : 0.18)),
            ),
            child: Row(
              children: [
                CircleAvatar(
                  radius: 17,
                  backgroundColor: _avatar(rider).withValues(alpha: faded ? 0.5 : 1),
                  child: Text(
                    _initials(rider, lang),
                    style: theme.textTheme.labelMedium?.copyWith(
                      color: Colors.white,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: Text(
                    rider.fullName(lang),
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: theme.textTheme.titleMedium?.copyWith(
                      color: Colors.white.withValues(alpha: faded ? 0.5 : 1),
                      fontWeight: FontWeight.w700,
                      decoration: tapped ? TextDecoration.lineThrough : null,
                      decorationColor: Colors.white.withValues(alpha: 0.6),
                    ),
                  ),
                ),
                if (badge != null)
                  Container(
                    padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                    decoration: BoxDecoration(
                      color: rider.notRiding
                          ? Colors.white.withValues(alpha: 0.18)
                          : DriverColors.gold,
                      borderRadius: BorderRadius.circular(8),
                    ),
                    child: Text(
                      badge,
                      style: theme.textTheme.labelSmall?.copyWith(
                        color: rider.notRiding ? Colors.white : DriverColors.deep,
                        fontWeight: FontWeight.w700,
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

/// Every child of the trip with where they are; tap one to correct it.
class DriverRiderList extends ConsumerWidget {
  const DriverRiderList({super.key, required this.canMark});

  final bool canMark;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(stringsProvider);
    final marks = ref.watch(driverMarksProvider);
    if (marks.riders.isEmpty) return const SizedBox.shrink();
    final count = busCount(marks.riders);
    final lang = s.lang;
    final theme = Theme.of(context);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        DriverSection(
          s.t('students.everyone'),
          note: '${count.on} ${s.f('students.ofN', {'n': '${count.of}'})}',
        ),
        if (marks.pending > 0)
          Padding(
            padding: const EdgeInsets.fromLTRB(4, 0, 4, 8),
            child: Text(
              s.f('students.pending', {'n': '${marks.pending}'}),
              style: theme.textTheme.bodyMedium?.copyWith(color: DriverColors.gold),
            ),
          ),
        DriverGroup(
          children: [
            for (final r in marks.riders)
              _RiderRow(
                rider: r,
                lang: lang,
                status: _statusText(s, r),
                onTap: canMark && !r.notRiding ? () => _correct(context, ref, s, r) : null,
              ),
          ],
        ),
      ],
    );
  }

  static String _statusText(AppStrings s, Rider r) {
    if (r.notRiding) return s.t('students.notRiding');
    return switch (r.status) {
      RiderStatus.waiting => s.t('students.waiting'),
      RiderStatus.on => s.t('students.gotOn'),
      RiderStatus.off => s.t('students.gotOff'),
      RiderStatus.notHere => s.t('students.notHere'),
    };
  }

  Future<void> _correct(BuildContext context, WidgetRef ref, AppStrings s, Rider r) async {
    final options = <(String, VoidCallback)>[];
    final c = ref.read(driverMarksProvider.notifier);
    switch (r.status) {
      case RiderStatus.waiting:
        options
          ..add((s.t('students.gotOn'), () => c.mark({r.studentId: MarkKind.on})))
          ..add((s.t('students.notHere'), () => c.mark({r.studentId: MarkKind.notHere})));
      case RiderStatus.on:
        options
          ..add((s.t('students.gotOff'), () => c.mark({r.studentId: MarkKind.off})))
          ..add((s.t('students.undoOn'), () => c.undo(r.studentId, MarkKind.on)));
      case RiderStatus.off:
        options.add((s.t('students.undoOff'), () => c.undo(r.studentId, MarkKind.off)));
      case RiderStatus.notHere:
        options
          ..add((s.t('students.gotOn'), () => c.mark({r.studentId: MarkKind.on})))
          ..add((s.t('students.undoNotHere'), () => c.undo(r.studentId, MarkKind.notHere)));
    }
    await showModalBottomSheet<void>(
      context: context,
      showDragHandle: true,
      useSafeArea: true,
      builder: (context) {
        final theme = Theme.of(context);
        return Padding(
          padding: const EdgeInsets.fromLTRB(22, 0, 22, 24),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text(
                r.fullName(s.lang),
                textAlign: TextAlign.center,
                style: theme.textTheme.headlineSmall?.copyWith(fontWeight: FontWeight.w700),
              ),
              const SizedBox(height: 16),
              for (final (label, action) in options) ...[
                SizedBox(
                  height: 60,
                  child: FilledButton.tonal(
                    style: FilledButton.styleFrom(
                      shape: const StadiumBorder(),
                      textStyle: theme.textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w700),
                    ),
                    onPressed: () {
                      Navigator.pop(context);
                      action();
                    },
                    child: Text(label),
                  ),
                ),
                const SizedBox(height: 10),
              ],
            ],
          ),
        );
      },
    );
  }
}

class _RiderRow extends StatelessWidget {
  const _RiderRow({required this.rider, required this.lang, required this.status, this.onTap});

  final Rider rider;
  final String lang;
  final String status;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final scheme = theme.colorScheme;
    final (icon, colour) = rider.notRiding
        ? (Icons.remove_circle_outline_rounded, scheme.onSurfaceVariant)
        : switch (rider.status) {
            RiderStatus.on => (Icons.check_circle_rounded, const Color(0xFF34C759)),
            RiderStatus.off => (Icons.home_rounded, scheme.primary),
            RiderStatus.notHere => (Icons.cancel_rounded, const Color(0xFFFF9500)),
            RiderStatus.waiting => (Icons.radio_button_unchecked_rounded, scheme.outline),
          };
    final line = [
      if (rider.stop != null) stopLabel(AppStrings(lang), rider.stop!),
      if (rider.grade(lang) != null) rider.grade(lang)!,
    ].join(' · ');
    return InkWell(
      onTap: onTap,
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
        child: Row(
          children: [
            Icon(icon, color: colour, size: 28),
            const SizedBox(width: 14),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    rider.fullName(lang),
                    style: theme.textTheme.bodyLarge?.copyWith(
                      fontWeight: FontWeight.w600,
                      color: rider.notRiding ? scheme.onSurfaceVariant : null,
                    ),
                  ),
                  if (line.isNotEmpty)
                    Text(
                      line,
                      style: theme.textTheme.bodySmall?.copyWith(color: scheme.onSurfaceVariant),
                    ),
                ],
              ),
            ),
            Text(status, style: theme.textTheme.bodyMedium?.copyWith(color: colour)),
          ],
        ),
      ),
    );
  }
}

/// On the driver's phone when a bus assistant ticks the children.
class DriverAssistantNote extends ConsumerWidget {
  const DriverAssistantNote({super.key, required this.name});

  final String? name;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(stringsProvider);
    final theme = Theme.of(context);
    final who = (name ?? '').isEmpty ? s.t('students.theAssistant') : name!;
    return Material(
      color: DriverColors.card(context),
      borderRadius: BorderRadius.circular(22),
      child: Padding(
        padding: const EdgeInsets.fromLTRB(18, 18, 18, 20),
        child: Column(
          children: [
            CircleAvatar(
              radius: 24,
              backgroundColor: const Color(0xFF8A5A2B),
              child: Text(
                who.characters.first.toUpperCase(),
                style: theme.textTheme.titleMedium?.copyWith(
                  color: Colors.white,
                  fontWeight: FontWeight.w700,
                ),
              ),
            ),
            const SizedBox(height: 10),
            Text(
              s.f('students.markedBy', {'name': who}),
              textAlign: TextAlign.center,
              style: theme.textTheme.titleLarge?.copyWith(fontWeight: FontWeight.w700),
            ),
            const SizedBox(height: 4),
            Text(
              s.f('students.markedByLine', {'name': who}),
              textAlign: TextAlign.center,
              style: theme.textTheme.bodyMedium?.copyWith(
                color: theme.colorScheme.onSurfaceVariant,
              ),
            ),
          ],
        ),
      ),
    );
  }
}
