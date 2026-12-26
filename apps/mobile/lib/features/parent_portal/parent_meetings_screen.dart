import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:intl/intl.dart';

import '../../core/theme/tokens.dart';
import '../../l10n/formats.dart';
import '../../l10n/strings.dart';
import '../student/student_ui.dart';
import 'parent_portal_providers.dart';
import 'parent_requests_screen.dart';
import 'parent_ui.dart';

/// The Meetings folder of Requests: the parent's bookings and the teachers' open times for the
/// selected child.
class ParentMeetingsFolder extends ConsumerWidget {
  const ParentMeetingsFolder({super.key});

  String _when(AppFormats f, String iso) {
    final d = DateTime.tryParse(iso)?.toLocal();
    if (d == null) return iso;
    return '${DateFormat.MMMEd(f.lang).format(d)} · ${DateFormat.jm(f.lang).format(d)}';
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(stringsProvider);
    final f = ref.watch(formatsProvider);
    final bookings = ref.watch(ptmBookingsProvider);
    final slots = ref.watch(openPtmSlotsProvider);
    final child = ref.watch(selectedChildIdProvider);
    final active = (bookings.valueOrNull ?? const []).where((b) => b.status != 'CANCELLED').toList();
    final open = slots.valueOrNull ?? const [];

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        ParentLeadCard(
          label: s.t('parent.meetings.booked'),
          value: f.number(active.length),
          note: open.isEmpty
              ? s.t('empty.noOpenSlots')
              : s.f('parent.meetings.openN', {'n': f.number(open.length)}),
        ),
        StudentSectionTitle(title: s.t('meetings.yourBookings')),
        bookings.when(
          loading: () => const Center(child: CircularProgressIndicator()),
          error: (e, _) => StudentQuiet(
            text: s.t('common.loadError'),
            action: s.t('common.retry'),
            onAction: () => ref.invalidate(ptmBookingsProvider),
          ),
          data: (list) => list.isEmpty
              ? StudentQuiet(text: s.t('empty.noBookings'))
              : StudentPanelRows(
                  children: [
                    for (final b in list)
                      ParentRow(
                        icon: Icons.groups_outlined,
                        title: s.t('parent.meetings.meeting'),
                        trailing: ParentStatusWord(
                          text: b.status == 'CANCELLED'
                              ? s.t('parent.status.cancelled')
                              : s.t('parent.status.booked'),
                          tone: b.status == 'CANCELLED' ? StatusTone.quiet : StatusTone.done,
                        ),
                        chevron: false,
                        onTap: b.status == 'CANCELLED'
                            ? null
                            : () async {
                                final ok = await confirmParentStep(
                                  context,
                                  s,
                                  title: s.t('parent.meetings.cancelAsk'),
                                  action: s.t('parent.meetings.cancel'),
                                );
                                if (!ok) return;
                                await ref.read(parentPortalApiProvider).cancelBooking(b.id);
                                ref.invalidate(ptmBookingsProvider);
                                ref.invalidate(openPtmSlotsProvider);
                                ref.invalidate(childDashboardProvider);
                              },
                      ),
                  ],
                ),
        ),
        StudentSectionTitle(title: s.t('parent.meetings.open')),
        slots.when(
          loading: () => const Center(child: CircularProgressIndicator()),
          error: (e, _) => StudentQuiet(
            text: s.t('common.loadError'),
            action: s.t('common.retry'),
            onAction: () => ref.invalidate(openPtmSlotsProvider),
          ),
          data: (list) => list.isEmpty
              ? StudentQuiet(text: s.t('empty.noOpenSlots'))
              : StudentPanelRows(
                  children: [
                    for (final slot in list)
                      ParentRow(
                        icon: Icons.schedule_rounded,
                        title: _when(f, slot.startsAt),
                        subtitle: slot.location ?? s.t('meetings.locationTbd'),
                        trailing: FilledButton.tonal(
                          onPressed: child == null
                              ? null
                              : () async {
                                  final messenger = ScaffoldMessenger.of(context);
                                  try {
                                    await ref
                                        .read(parentPortalApiProvider)
                                        .bookSlot(slotId: slot.id, studentId: child);
                                    ref.invalidate(ptmBookingsProvider);
                                    ref.invalidate(openPtmSlotsProvider);
                                    ref.invalidate(childDashboardProvider);
                                  } catch (_) {
                                    messenger.showSnackBar(
                                      SnackBar(content: Text(s.t('meetings.bookFailed'))),
                                    );
                                  }
                                },
                          child: Text(s.t('meetings.book')),
                        ),
                      ),
                  ],
                ),
        ),
        const SizedBox(height: AppSpace.sm),
      ],
    );
  }
}
