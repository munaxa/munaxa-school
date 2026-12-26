import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:intl/intl.dart' hide TextDirection;

import '../../core/theme/tokens.dart';
import '../../data/academics/child_record_api.dart';
import '../../data/student/student_api.dart';
import '../../l10n/formats.dart';
import '../../l10n/strings.dart';
import '../student/student_ui.dart';
import 'child_record_providers.dart';

/// How many school days the attendance strip shows.
const attendanceStripDays = 20;

String _badgeName(EarnedAchievement b, String lang) =>
    lang == 'ar' ? b.nameAr : b.nameEn;

/// A badge: a round gold medal with the badge's own mark (a short emoji or letter) or a star.
class BadgeMedal extends StatelessWidget {
  const BadgeMedal({super.key, required this.badge, this.size = 44});

  final EarnedAchievement badge;
  final double size;

  @override
  Widget build(BuildContext context) {
    final dark = Theme.of(context).brightness == Brightness.dark;
    final mark = badge.icon?.trim() ?? '';
    // Only a short mark (an emoji or a letter) is drawn; icon names from the admin are not.
    final drawn =
        mark.isNotEmpty &&
        mark.characters.length <= 2 &&
        !RegExp(r'^[a-z_-]{3,}$').hasMatch(mark);
    return ExcludeSemantics(
      child: Container(
        width: size,
        height: size,
        alignment: Alignment.center,
        decoration: BoxDecoration(
          shape: BoxShape.circle,
          gradient: LinearGradient(
            begin: Alignment.topLeft,
            end: Alignment.bottomRight,
            colors: dark
                ? [StudentWarm.dark, StudentWarm.light]
                : [
                    StudentWarm.light.withValues(alpha: 0.85),
                    StudentWarm.light,
                  ],
          ),
          border: Border.all(
            color: StudentWarm.ink.withValues(alpha: 0.25),
            width: 1.5,
          ),
        ),
        child: drawn
            ? Text(mark, style: TextStyle(fontSize: size * 0.45, height: 1))
            : Icon(Icons.star_rounded, size: size * 0.55, color: Colors.white),
      ),
    );
  }
}

/// The colour of a day's attendance mark.
Color attendanceColor(BuildContext context, AttendanceDay day) {
  final colors = Theme.of(context).colorScheme;
  if (day.isAbsent) return colors.error;
  if (day.isLate) return StudentWarm.light;
  if (day.isExcused) return colors.outline;
  return studentAccent(context).withValues(alpha: 0.55);
}

String attendanceWord(AppStrings s, AttendanceDay day) =>
    s.t(switch (day.status) {
      'ABSENT' => 'record.absent',
      'LATE' => 'record.late',
      'EXCUSED' => 'record.excused',
      _ => 'record.present',
    });

/// "1 late · 2 absent" for the days given, or "Present every day".
String attendanceSummary(AppStrings s, AppFormats f, List<AttendanceDay> days) {
  final late = days.where((d) => d.isLate).length;
  final absent = days.where((d) => d.isAbsent).length;
  if (late == 0 && absent == 0) return s.t('record.allPresent');
  return s.f('record.lateAbsent', {
    'late': f.number(late),
    'absent': f.number(absent),
  });
}

/// The last school days as a row of small bars, oldest first, absent and late days marked.
class AttendanceStrip extends StatelessWidget {
  const AttendanceStrip({super.key, required this.days});

  /// Newest first, as the API gives them.
  final List<AttendanceDay> days;

  @override
  Widget build(BuildContext context) {
    final shown = days.take(attendanceStripDays).toList().reversed.toList();
    return ExcludeSemantics(
      child: Row(
        children: [
          for (var i = 0; i < attendanceStripDays; i++) ...[
            if (i > 0) const SizedBox(width: 3),
            Expanded(
              child: Container(
                height: 16,
                decoration: BoxDecoration(
                  color: i < shown.length
                      ? attendanceColor(context, shown[i])
                      : Theme.of(
                          context,
                        ).colorScheme.outlineVariant.withValues(alpha: 0.5),
                  borderRadius: BorderRadius.circular(4),
                ),
              ),
            ),
          ],
        ],
      ),
    );
  }
}

/// A tappable row of a panel: a title, a line under it, an optional picture under that, and a
/// chevron.
class _RecordRow extends StatelessWidget {
  const _RecordRow({
    required this.icon,
    required this.title,
    required this.subtitle,
    required this.onTap,
    this.trailing,
    this.below,
  });

  final IconData icon;
  final String title;
  final String subtitle;
  final VoidCallback onTap;
  final String? trailing;
  final Widget? below;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final colors = theme.colorScheme;
    final count = trailing;
    final extra = below;
    final rtl = Directionality.of(context) == TextDirection.rtl;
    return InkWell(
      onTap: onTap,
      child: Padding(
        padding: const EdgeInsetsDirectional.fromSTEB(
          AppSpace.lg,
          AppSpace.md,
          AppSpace.md,
          AppSpace.md,
        ),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Padding(
              padding: const EdgeInsets.only(top: 2),
              child: Icon(icon, size: 24, color: studentAccent(context)),
            ),
            const SizedBox(width: AppSpace.md + 2),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Expanded(
                        child: Text(
                          title,
                          style: theme.textTheme.titleMedium?.copyWith(
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                      ),
                      if (count != null)
                        Text(
                          count,
                          style: theme.textTheme.bodyMedium?.copyWith(
                            color: colors.onSurfaceVariant,
                          ),
                        ),
                    ],
                  ),
                  const SizedBox(height: 2),
                  Text(
                    subtitle,
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                    style: theme.textTheme.bodyMedium?.copyWith(
                      color: colors.onSurfaceVariant,
                    ),
                  ),
                  if (extra != null) ...[
                    const SizedBox(height: AppSpace.sm),
                    extra,
                  ],
                ],
              ),
            ),
            const SizedBox(width: AppSpace.xs),
            Padding(
              padding: const EdgeInsets.only(top: 2),
              child: Icon(
                rtl ? Icons.chevron_left : Icons.chevron_right,
                color: colors.outline,
              ),
            ),
          ],
        ),
      ),
    );
  }
}

void _open(BuildContext context, Widget screen) =>
    Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => screen));

/// Parent Home: "Lina at school": behaviour notes, badges and attendance, each opening its list.
class ChildAtSchoolSection extends ConsumerWidget {
  const ChildAtSchoolSection({super.key, required this.childName});

  final String childName;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(stringsProvider);
    final f = ref.watch(formatsProvider);
    final notes = ref.watch(childBehaviorProvider).valueOrNull;
    final badges = ref.watch(badgesProvider).valueOrNull;
    final days = ref.watch(childAttendanceProvider).valueOrNull;
    if (notes == null && badges == null && days == null) {
      return const SizedBox.shrink();
    }
    final latest = (notes ?? const []).isEmpty ? null : notes!.first;
    final writer = latest == null
        ? null
        : (f.lang == 'ar' ? latest.writtenByAr : latest.writtenByEn);
    return Padding(
      padding: const EdgeInsets.only(bottom: 16),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          StudentSectionTitle(
            title: s.f('record.atSchool', {'name': childName}),
          ),
          StudentPanelRows(
            children: [
              _RecordRow(
                icon: Icons.sticky_note_2_outlined,
                title: s.t('record.behavior'),
                trailing: (notes ?? const []).isEmpty
                    ? null
                    : f.number(notes!.length),
                subtitle: latest == null
                    ? s.t('record.noNotes')
                    : [
                        latest.title,
                        if (writer != null) writer,
                        DateFormat.MMMd(f.lang).format(latest.date),
                      ].join(' · '),
                onTap: () => _open(context, const BehaviorNotesScreen()),
              ),
              _RecordRow(
                icon: Icons.emoji_events_outlined,
                title: s.t('record.badges'),
                trailing: (badges ?? const []).isEmpty
                    ? null
                    : f.number(badges!.length),
                subtitle: (badges ?? const []).isEmpty
                    ? s.t('record.noBadges')
                    : badges!
                          .take(3)
                          .map((b) => _badgeName(b, f.lang))
                          .join(' · '),
                below: (badges ?? const []).isEmpty
                    ? null
                    : Row(
                        children: [
                          for (final b in badges!.take(5)) ...[
                            BadgeMedal(badge: b, size: 30),
                            const SizedBox(width: AppSpace.xs),
                          ],
                        ],
                      ),
                onTap: () => _open(context, const BadgesScreen()),
              ),
              _RecordRow(
                icon: Icons.event_available_outlined,
                title: s.t('record.attendance'),
                subtitle: (days ?? const []).isEmpty
                    ? s.t('record.noAttendance')
                    : attendanceSummary(
                        s,
                        f,
                        days!.take(attendanceStripDays).toList(),
                      ),
                below: (days ?? const []).isEmpty
                    ? null
                    : AttendanceStrip(days: days!),
                onTap: () => _open(context, const AttendanceHistoryScreen()),
              ),
            ],
          ),
        ],
      ),
    );
  }
}

Widget _listScaffold(
  BuildContext context, {
  required String title,
  required Future<void> Function() onRefresh,
  required List<Widget> children,
}) {
  final bottom = MediaQuery.paddingOf(context).bottom;
  return Scaffold(
    backgroundColor: studentPageColor(context),
    appBar: AppBar(title: Text(title), backgroundColor: studentPageColor(context)),
    body: RefreshIndicator.adaptive(
      onRefresh: onRefresh,
      child: ListView(
        padding: EdgeInsets.only(
          top: AppSpace.lg,
          bottom: bottom + AppSpace.xxl,
        ),
        children: children,
      ),
    ),
  );
}

/// Every badge earned: a medal, its name, when, and its points.
class BadgesScreen extends ConsumerWidget {
  const BadgesScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(stringsProvider);
    final f = ref.watch(formatsProvider);
    final theme = Theme.of(context);
    final badges = ref.watch(badgesProvider);
    final list = badges.valueOrNull ?? const <EarnedAchievement>[];
    return _listScaffold(
      context,
      title: s.t('record.badges'),
      onRefresh: () async {
        ref.invalidate(badgesProvider);
        await ref.read(badgesProvider.future);
      },
      children: [
        if (badges.isLoading && list.isEmpty)
          const Center(child: CircularProgressIndicator.adaptive())
        else if (list.isEmpty)
          StudentQuiet(text: s.t('record.noBadgesYet'))
        else
          StudentPanelRows(
            indent: 76,
            children: [
              for (final b in list)
                MergeSemantics(
                  child: Padding(
                    padding: const EdgeInsets.symmetric(
                      horizontal: AppSpace.lg,
                      vertical: AppSpace.md,
                    ),
                    child: Row(
                      children: [
                        BadgeMedal(badge: b),
                        const SizedBox(width: AppSpace.md),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                _badgeName(b, f.lang),
                                style: theme.textTheme.titleMedium?.copyWith(
                                  fontWeight: FontWeight.w600,
                                ),
                              ),
                              Text(
                                s.f('record.earnedOn', {
                                  'date': DateFormat.yMMMd(f.lang).format(
                                    DateTime.parse(b.earnedAt).toLocal(),
                                  ),
                                }),
                                style: theme.textTheme.bodyMedium?.copyWith(
                                  color: theme.colorScheme.onSurfaceVariant,
                                ),
                              ),
                            ],
                          ),
                        ),
                        if (b.points > 0)
                          StudentChip(
                            label: s.f('record.points', {
                              'n': f.number(b.points),
                            }),
                          ),
                      ],
                    ),
                  ),
                ),
            ],
          ),
      ],
    );
  }
}

/// A child's attendance: the strip of recent days, then every day they were absent, late or
/// excused.
class AttendanceHistoryScreen extends ConsumerWidget {
  const AttendanceHistoryScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(stringsProvider);
    final f = ref.watch(formatsProvider);
    final theme = Theme.of(context);
    final async = ref.watch(childAttendanceProvider);
    final days = async.valueOrNull ?? const <AttendanceDay>[];
    final missed = days.where((d) => d.status != 'PRESENT').toList();
    return _listScaffold(
      context,
      title: s.t('record.attendance'),
      onRefresh: () async {
        ref.invalidate(childAttendanceProvider);
        await ref.read(childAttendanceProvider.future);
      },
      children: [
        if (async.isLoading && days.isEmpty)
          const Center(child: CircularProgressIndicator.adaptive())
        else if (days.isEmpty)
          StudentQuiet(text: s.t('record.noAttendance'))
        else ...[
          StudentPanel(
            child: Padding(
              padding: const EdgeInsets.all(AppSpace.lg),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    s.f('record.lastDays', {
                      'n': f.number(attendanceStripDays),
                    }),
                    style: theme.textTheme.labelLarge?.copyWith(
                      color: theme.colorScheme.onSurfaceVariant,
                    ),
                  ),
                  const SizedBox(height: AppSpace.xs),
                  Text(
                    attendanceSummary(
                      s,
                      f,
                      days.take(attendanceStripDays).toList(),
                    ),
                    style: theme.textTheme.titleMedium?.copyWith(
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                  const SizedBox(height: AppSpace.md),
                  AttendanceStrip(days: days),
                ],
              ),
            ),
          ),
          StudentSectionTitle(title: s.t('record.missedDays')),
          if (missed.isEmpty)
            StudentQuiet(text: s.t('record.allPresent'))
          else
            StudentPanelRows(
              indent: AppSpace.lg + 14 + AppSpace.md,
              children: [
                for (final d in missed)
                  MergeSemantics(
                    child: Padding(
                      padding: const EdgeInsets.symmetric(
                        horizontal: AppSpace.lg,
                        vertical: AppSpace.md,
                      ),
                      child: Row(
                        children: [
                          Container(
                            width: 14,
                            height: 14,
                            decoration: BoxDecoration(
                              color: attendanceColor(context, d),
                              shape: BoxShape.circle,
                            ),
                          ),
                          const SizedBox(width: AppSpace.md),
                          Expanded(
                            child: Text(
                              DateFormat.MMMMEEEEd(f.lang).format(d.date),
                              style: theme.textTheme.bodyLarge,
                            ),
                          ),
                          Text(
                            attendanceWord(s, d),
                            style: theme.textTheme.bodyLarge?.copyWith(
                              fontWeight: FontWeight.w600,
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
              ],
            ),
        ],
      ],
    );
  }
}

/// Every note teachers wrote about the child, newest first.
class BehaviorNotesScreen extends ConsumerWidget {
  const BehaviorNotesScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(stringsProvider);
    final f = ref.watch(formatsProvider);
    final theme = Theme.of(context);
    final colors = theme.colorScheme;
    final async = ref.watch(childBehaviorProvider);
    final notes = async.valueOrNull ?? const <BehaviorNote>[];
    return _listScaffold(
      context,
      title: s.t('record.behavior'),
      onRefresh: () async {
        ref.invalidate(childBehaviorProvider);
        await ref.read(childBehaviorProvider.future);
      },
      children: [
        if (async.isLoading && notes.isEmpty)
          const Center(child: CircularProgressIndicator.adaptive())
        else if (notes.isEmpty)
          StudentQuiet(text: s.t('record.noNotes'))
        else
          StudentPanelRows(
            indent: AppSpace.lg,
            children: [
              for (final n in notes)
                MergeSemantics(
                  child: Padding(
                    padding: const EdgeInsets.all(AppSpace.lg),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Row(
                          children: [
                            StudentChip(
                              label: s.t(switch (n.type) {
                                'POSITIVE' => 'record.positive',
                                'NEGATIVE' => 'record.negative',
                                _ => 'record.neutral',
                              }),
                            ),
                            const Spacer(),
                            Text(
                              DateFormat.MMMd(f.lang).format(n.date),
                              style: theme.textTheme.bodyMedium?.copyWith(
                                color: colors.onSurfaceVariant,
                              ),
                            ),
                          ],
                        ),
                        const SizedBox(height: AppSpace.sm),
                        Text(
                          n.title,
                          style: theme.textTheme.titleMedium?.copyWith(
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                        if ((n.description ?? '').isNotEmpty)
                          Text(
                            n.description!,
                            style: theme.textTheme.bodyMedium,
                          ),
                        if ((f.lang == 'ar' ? n.writtenByAr : n.writtenByEn) !=
                            null)
                          Padding(
                            padding: const EdgeInsets.only(top: AppSpace.xs),
                            child: Text(
                              f.lang == 'ar' ? n.writtenByAr! : n.writtenByEn!,
                              style: theme.textTheme.bodySmall?.copyWith(
                                color: colors.onSurfaceVariant,
                              ),
                            ),
                          ),
                      ],
                    ),
                  ),
                ),
            ],
          ),
      ],
    );
  }
}
