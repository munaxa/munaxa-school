import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:intl/intl.dart';

import '../../core/theme/tokens.dart';
import '../../data/bus/bus_api.dart';
import '../../l10n/strings.dart';
import '../bus/bus_providers.dart';
import '../student/student_ui.dart';
import 'parent_ui.dart';

/// What the bus ticked for this child today (got on, at school, got off, not here); null when
/// the child has no bus.
final childBusTodayProvider = FutureProvider.autoDispose.family<List<BusDayEvent>?, String>((
  ref,
  studentId,
) async {
  final view = await ref.watch(busApiProvider).childBus(studentId);
  return view.assigned ? view.today : null;
});

/// The days a parent said this child will not ride.
final childBusSkipsProvider = FutureProvider.autoDispose.family<List<BusSkip>, String>((
  ref,
  studentId,
) async {
  return ref.watch(busApiProvider).skips(studentId);
});

String _ymd(DateTime d) => DateFormat('yyyy-MM-dd').format(d);

/// "Today", "Tomorrow" or the day's name and date.
String skipDayLabel(AppStrings s, String ymd, DateTime now) {
  final today = DateTime(now.year, now.month, now.day);
  final day = DateTime.parse(ymd);
  final diff = day.difference(today).inDays;
  if (diff == 0) return s.t('skip.today');
  if (diff == 1) return s.t('skip.tomorrow');
  return DateFormat.MMMEd(s.lang).format(day);
}

String _parts(AppStrings s, bool morning, bool afternoon) => morning && afternoon
    ? s.t('skip.both')
    : morning
    ? s.t('skip.morning')
    : s.t('skip.afternoon');

/// Under the Bus tab's map: "Lina today" and the Not riding days.
class ParentBusDaySection extends ConsumerWidget {
  const ParentBusDaySection({super.key, required this.studentId, this.now});

  final String studentId;

  /// Fixed clock for tests and screenshots.
  final DateTime? now;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(stringsProvider);
    final name = childFirstName(ref);
    final today = ref.watch(childBusTodayProvider(studentId)).valueOrNull ?? const [];
    final skips = ref.watch(childBusSkipsProvider(studentId));
    final clock = now ?? DateTime.now();
    final theme = Theme.of(context);
    final colors = theme.colorScheme;

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        if (today.isNotEmpty) ...[
          StudentSectionTitle(title: s.f('busday.today', {'name': name})),
          StudentPanelRows(children: [for (final e in today) _DayRow(event: e)]),
          Padding(
            padding: const EdgeInsets.fromLTRB(AppSpace.screen, AppSpace.sm, AppSpace.screen, 0),
            child: Text(
              s.t('busday.note'),
              style: theme.textTheme.bodySmall?.copyWith(color: colors.onSurfaceVariant),
            ),
          ),
        ],
        StudentSectionTitle(title: s.t('skip.title')),
        // A clear button, not a small link (owner, 29 Dec 2026).
        Padding(
          padding: const EdgeInsets.fromLTRB(AppSpace.screen, 0, AppSpace.screen, AppSpace.md),
          child: FilledButton.tonalIcon(
            style: FilledButton.styleFrom(
              minimumSize: const Size.fromHeight(52),
              shape: const StadiumBorder(),
              textStyle: theme.textTheme.titleSmall?.copyWith(fontWeight: FontWeight.w700),
            ),
            onPressed: () => _openSheet(context, ref, s, name, clock),
            icon: const Icon(Icons.event_busy_rounded),
            label: Text(s.f('skip.button', {'name': name})),
          ),
        ),
        switch (skips) {
          AsyncData(:final value) when value.isNotEmpty => StudentPanelRows(
            indent: AppSpace.lg,
            children: [
              for (final k in value)
                ParentRow(
                  title: skipDayLabel(s, k.date, clock),
                  subtitle: _parts(s, k.morning, k.afternoon),
                  chevron: false,
                  trailing: TextButton(
                    onPressed: () => _remove(ref, k),
                    child: Text(
                      k.date == _ymd(clock)
                          ? s.f('skip.removeToday', {'name': name})
                          : s.t('skip.remove'),
                    ),
                  ),
                ),
            ],
          ),
          AsyncLoading() => const Padding(
            padding: EdgeInsets.all(AppSpace.lg),
            child: Center(child: CircularProgressIndicator()),
          ),
          _ => Padding(
            padding: const EdgeInsets.symmetric(horizontal: AppSpace.screen),
            child: Text(
              s.t('skip.none'),
              style: theme.textTheme.bodyMedium?.copyWith(color: colors.onSurfaceVariant),
            ),
          ),
        },
      ],
    );
  }

  Future<void> _remove(WidgetRef ref, BusSkip k) async {
    try {
      await ref.read(busApiProvider).deleteSkip(studentId, k.id);
    } catch (_) {
      // Shown again on the next load.
    }
    ref.invalidate(childBusSkipsProvider(studentId));
  }

  Future<void> _openSheet(
    BuildContext context,
    WidgetRef ref,
    AppStrings s,
    String name,
    DateTime now,
  ) async {
    final saved = await showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      useSafeArea: true,
      builder: (_) => NotRidingSheet(studentId: studentId, name: name, now: now),
    );
    ref.invalidate(childBusSkipsProvider(studentId));
    if (saved == true && context.mounted) {
      ScaffoldMessenger.maybeOf(
        context,
      )?.showSnackBar(SnackBar(content: Text(s.f('skip.saved', {'name': name}))));
    }
  }
}

class _DayRow extends ConsumerWidget {
  const _DayRow({required this.event});

  final BusDayEvent event;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(stringsProvider);
    final missed = event.event.startsWith('NOT_HERE');
    final colour = missed ? const Color(0xFFFF9500) : const Color(0xFF34C759);
    return ParentRow(
      leading: Icon(
        missed ? Icons.cancel_rounded : Icons.check_circle_rounded,
        color: colour,
        size: 28,
      ),
      title: s.t('busday.${event.event}'),
      subtitle: event.stop,
      chevron: false,
      trailing: Text(
        DateFormat.jm(s.lang).format(event.at.toLocal()),
        style: Theme.of(context).textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w600),
      ),
    );
  }
}

/// Pick a day, the morning, the afternoon or both, and whether to be reminded.
class NotRidingSheet extends ConsumerStatefulWidget {
  const NotRidingSheet({super.key, required this.studentId, required this.name, required this.now});

  final String studentId;
  final String name;
  final DateTime now;

  @override
  ConsumerState<NotRidingSheet> createState() => _NotRidingSheetState();
}

class _NotRidingSheetState extends ConsumerState<NotRidingSheet> {
  late final List<DateTime> _days;
  late DateTime _day;
  String _part = 'both';
  bool _remind = true;
  bool _busy = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    final start = DateTime(widget.now.year, widget.now.month, widget.now.day);
    // The next school days (Jordan's weekend is Friday and Saturday).
    _days = [
      for (var i = 0; i < 21; i++)
        if (![DateTime.friday, DateTime.saturday].contains(start.add(Duration(days: i)).weekday))
          start.add(Duration(days: i)),
    ].take(10).toList();
    // After the morning bus has gone, tomorrow is the likely pick.
    final pastMorning = _days.first == start && widget.now.hour >= 12;
    _day = _days.length > 1 && pastMorning ? _days[1] : _days.first;
  }

  Future<void> _save() async {
    setState(() {
      _busy = true;
      _error = null;
    });
    final s = ref.read(stringsProvider);
    try {
      await ref
          .read(busApiProvider)
          .saveSkip(
            studentId: widget.studentId,
            date: _ymd(_day),
            morning: _part != 'afternoon',
            afternoon: _part != 'morning',
            remind: _remind,
          );
      if (mounted) Navigator.pop(context, true);
    } catch (_) {
      if (mounted) {
        setState(() {
          _busy = false;
          _error = s.t('skip.failed');
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final s = ref.watch(stringsProvider);
    final theme = Theme.of(context);
    final colors = theme.colorScheme;
    return Padding(
      padding: EdgeInsets.fromLTRB(
        AppSpace.screen,
        0,
        AppSpace.screen,
        AppSpace.xl + MediaQuery.viewInsetsOf(context).bottom,
      ),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(
            s.f('skip.sheetTitle', {'name': widget.name}),
            style: theme.textTheme.headlineSmall?.copyWith(fontWeight: FontWeight.w700),
          ),
          const SizedBox(height: 4),
          Text(
            s.t('skip.explain'),
            style: theme.textTheme.bodyMedium?.copyWith(color: colors.onSurfaceVariant),
          ),
          const SizedBox(height: AppSpace.lg),
          Text(s.t('skip.day'), style: theme.textTheme.titleSmall),
          const SizedBox(height: AppSpace.sm),
          SizedBox(
            height: 44,
            child: ListView.separated(
              scrollDirection: Axis.horizontal,
              itemCount: _days.length,
              separatorBuilder: (_, _) => const SizedBox(width: 8),
              itemBuilder: (_, i) => ChoiceChip(
                label: Text(skipDayLabel(s, _ymd(_days[i]), widget.now)),
                selected: _days[i] == _day,
                onSelected: (_) => setState(() => _day = _days[i]),
              ),
            ),
          ),
          const SizedBox(height: AppSpace.lg),
          SegmentedButton<String>(
            showSelectedIcon: false,
            segments: [
              ButtonSegment(value: 'morning', label: Text(s.t('skip.morning'))),
              ButtonSegment(value: 'afternoon', label: Text(s.t('skip.afternoon'))),
              ButtonSegment(value: 'both', label: Text(s.t('skip.both'))),
            ],
            selected: {_part},
            onSelectionChanged: (v) => setState(() => _part = v.first),
          ),
          const SizedBox(height: AppSpace.md),
          SwitchListTile.adaptive(
            contentPadding: EdgeInsets.zero,
            value: _remind,
            onChanged: (v) => setState(() => _remind = v),
            title: Text(s.t('skip.remind')),
            subtitle: Text(s.t('skip.remindLine')),
          ),
          if (_error != null)
            Padding(
              padding: const EdgeInsets.only(bottom: AppSpace.sm),
              child: Text(_error!, style: TextStyle(color: colors.error)),
            ),
          const SizedBox(height: AppSpace.sm),
          SizedBox(
            height: 54,
            child: FilledButton(
              style: FilledButton.styleFrom(shape: const StadiumBorder()),
              onPressed: _busy ? null : _save,
              child: Text(s.t('skip.save')),
            ),
          ),
        ],
      ),
    );
  }
}
