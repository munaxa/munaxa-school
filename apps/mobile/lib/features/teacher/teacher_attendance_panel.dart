import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../data/teacher/teacher_api.dart';
import '../../l10n/strings.dart';
import '../attendance/attendance_controller.dart';
import 'teacher_providers.dart';
import 'teacher_ui.dart';

const _statuses = ['PRESENT', 'LATE', 'ABSENT', 'EXCUSED'];

/// Attendance for one of the teacher's own classes: pick the day and lesson, tap a word for each
/// student, and save through the offline-first queue (optimistic; synced on reconnect; the server
/// bulk endpoint is idempotent and refuses classes the teacher does not teach). What was already
/// saved for that lesson is shown first.
class TeacherAttendancePanel extends ConsumerStatefulWidget {
  const TeacherAttendancePanel({
    super.key,
    required this.sectionId,
    this.initialPeriod,
    this.initialDate,
  });

  final String sectionId;
  final int? initialPeriod;
  final DateTime? initialDate;

  @override
  ConsumerState<TeacherAttendancePanel> createState() => _TeacherAttendancePanelState();
}

class _TeacherAttendancePanelState extends ConsumerState<TeacherAttendancePanel> {
  late DateTime _date = widget.initialDate ?? DateTime.now();
  late int _period = widget.initialPeriod ?? 1;

  /// Marks changed here and not saved yet.
  final Map<String, String> _marks = {};

  /// Marks already saved on the server for this lesson.
  Map<String, String> _saved = const {};
  bool _saving = false;

  @override
  void initState() {
    super.initState();
    _loadSaved();
  }

  Future<void> _loadSaved() async {
    final date = _date;
    final period = _period;
    try {
      final saved = await ref
          .read(teacherApiProvider)
          .savedAttendance(widget.sectionId, date, period);
      if (!mounted || date != _date || period != _period) return;
      setState(() => _saved = saved);
    } catch (_) {
      // Offline or not allowed: start from a blank roster, as before.
    }
  }

  void _setLesson({DateTime? date, int? period}) {
    setState(() {
      _date = date ?? _date;
      _period = period ?? _period;
      _marks.clear();
      _saved = const {};
    });
    _loadSaved();
  }

  Future<void> _pickDate() async {
    final picked = await showDatePicker(
      context: context,
      initialDate: _date,
      firstDate: DateTime.now().subtract(const Duration(days: 60)),
      lastDate: DateTime.now().add(const Duration(days: 1)),
    );
    if (picked != null) _setLesson(date: picked);
  }

  Future<void> _save() async {
    if (_marks.isEmpty) return;
    final strings = ref.read(stringsProvider);
    // Before saving, the teacher checks the names of the students newly marked absent: a wrong tap
    // would worry a parent (owner, 26 Dec 2026).
    final roster = ref.read(classRosterProvider(widget.sectionId)).valueOrNull ?? const [];
    final names = {for (final st in roster) st.id: st.name(strings.lang)};
    final newlyAbsent = [
      for (final e in _marks.entries)
        if (e.value == 'ABSENT' && _saved[e.key] != 'ABSENT') names[e.key] ?? '',
    ]..removeWhere((n) => n.isEmpty);
    if (newlyAbsent.isNotEmpty && !await _confirmAbsent(strings, newlyAbsent)) return;
    if (!mounted) return;
    setState(() => _saving = true);
    final messenger = ScaffoldMessenger.of(context);
    try {
      await ref
          .read(attendanceControllerProvider.notifier)
          .markMany(
            sectionId: widget.sectionId,
            date: TeacherApi.isoDate(_date),
            classNumber: _period,
            statusByStudentId: Map.of(_marks),
          );
      final pendingAfter = ref.read(attendanceControllerProvider);
      messenger.showSnackBar(
        SnackBar(
          content: Text(
            pendingAfter == 0
                ? '${strings.t('class.saved')} (${_marks.length})'
                : strings.t('class.queued'),
          ),
        ),
      );
      setState(() {
        _saved = {..._saved, ..._marks};
        _marks.clear();
      });
      ref.invalidate(teacherDayProvider(TeacherApi.isoDate(_date)));
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  /// Shows the absent names and asks the teacher to confirm them; true when confirmed.
  Future<bool> _confirmAbsent(AppStrings s, List<String> names) async {
    final today = TeacherApi.isoDate(DateTime.now()) == TeacherApi.isoDate(_date);
    final ok = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: Text(s.f('teacher.confirmAbsentTitle', {'n': '${names.length}'})),
        content: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              for (final name in names)
                Padding(
                  padding: const EdgeInsets.symmetric(vertical: 4),
                  child: Row(
                    children: [
                      Icon(Icons.circle, size: 9, color: TeacherColors.danger(context)),
                      const SizedBox(width: 10),
                      Expanded(
                        child: Text(
                          name,
                          style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w600),
                        ),
                      ),
                    ],
                  ),
                ),
              const SizedBox(height: 12),
              Text(
                s.t(today ? 'teacher.confirmAbsentToday' : 'teacher.confirmAbsentOtherDay'),
                style: TextStyle(fontSize: 14, color: TeacherColors.muted(context)),
              ),
            ],
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(context).pop(false),
            child: Text(s.t('teacher.confirmAbsentBack')),
          ),
          TextButton(
            onPressed: () => Navigator.of(context).pop(true),
            style: TextButton.styleFrom(foregroundColor: TeacherColors.danger(context)),
            child: Text(s.t('teacher.confirmAbsentYes')),
          ),
        ],
      ),
    );
    return ok == true;
  }

  @override
  Widget build(BuildContext context) {
    final pending = ref.watch(attendanceControllerProvider);
    final s = ref.watch(stringsProvider);
    final rosterAsync = ref.watch(classRosterProvider(widget.sectionId));
    final shown = {..._saved, ..._marks};
    int count(String st) => shown.values.where((v) => v == st).length;
    final others = [
      if (count('LATE') > 0) s.f('teacher.nLate', {'n': '${count('LATE')}'}),
      if (count('ABSENT') > 0) s.f('teacher.nAbsent', {'n': '${count('ABSENT')}'}),
      if (count('EXCUSED') > 0) s.f('teacher.nExcused', {'n': '${count('EXCUSED')}'}),
      if (_marks.isNotEmpty)
        s.t('teacher.notSavedYet')
      else if (_saved.isNotEmpty)
        s.t('teacher.saved'),
    ];

    return ListView(
      padding: const EdgeInsets.fromLTRB(16, 14, 16, 40),
      children: [
        if (pending > 0)
          Padding(
            padding: const EdgeInsets.only(bottom: 12),
            child: PanelGroup(
              children: [
                PanelRow(
                  leading: Icon(Icons.cloud_off, color: TeacherColors.warning(context)),
                  title: '$pending ${s.t('class.pendingSync')}',
                  trailing: TextButton(
                    onPressed: () => ref.read(attendanceControllerProvider.notifier).sync(),
                    child: Text(s.t('common.syncNow')),
                  ),
                ),
              ],
            ),
          ),
        LeadCard(
          label: s.f('teacher.periodOnDay', {
            'n': '$_period',
            'day': '${weekdayName(_date, s.lang)}, ${shortDate(_date, s.lang)}',
          }),
          value: '${count('PRESENT')}',
          unit: s.t('teacher.present'),
          line: others.isEmpty ? s.t('teacher.tapAWord') : others.join(' · '),
          buttonLabel: _saving ? s.t('auth.saving') : s.t('teacher.save'),
          busy: _saving || _marks.isEmpty,
          onButton: _save,
        ),
        const SizedBox(height: 12),
        Row(
          children: [
            Expanded(
              child: _Picker(
                label: s.t('teacher.day'),
                value: '${weekdayName(_date, s.lang)}, ${shortDate(_date, s.lang)}',
                onTap: _pickDate,
              ),
            ),
            const SizedBox(width: 10),
            Expanded(
              child: PopupMenuButton<int>(
                tooltip: s.t('class.period'),
                onSelected: (p) => _setLesson(period: p),
                itemBuilder: (_) => [
                  for (var p = 1; p <= 8; p++)
                    PopupMenuItem(value: p, child: Text(s.f('teacher.periodN', {'n': '$p'}))),
                ],
                child: _Picker(
                  label: s.t('class.period'),
                  value: s.f('teacher.periodN', {'n': '$_period'}),
                ),
              ),
            ),
          ],
        ),
        rosterAsync.when(
          loading: () => const Padding(
            padding: EdgeInsets.all(32),
            child: Center(child: CircularProgressIndicator()),
          ),
          error: (e, _) => PanelNote(
            s.t('common.loadError'),
            retryLabel: s.t('common.retry'),
            onRetry: () => ref.invalidate(classRosterProvider(widget.sectionId)),
          ),
          data: (students) {
            if (students.isEmpty) return PanelNote(s.t('empty.noStudents'));
            return Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                PanelSection(
                  s.t('teacher.studentsTitle'),
                  action: s.t('class.markAllPresent'),
                  onAction: () => setState(() {
                    for (final st in students) {
                      if (shown[st.id] == null) _marks[st.id] = 'PRESENT';
                    }
                  }),
                ),
                PanelGroup(
                  indent: 16,
                  children: [
                    for (final st in students)
                      _StudentMarkRow(
                        student: st,
                        status: shown[st.id],
                        onChanged: (status) => setState(() => _marks[st.id] = status),
                      ),
                  ],
                ),
              ],
            );
          },
        ),
      ],
    );
  }
}

class _Picker extends StatelessWidget {
  const _Picker({required this.label, required this.value, this.onTap});

  final String label;
  final String value;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final body = Padding(
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 9),
      child: Row(
        children: [
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(label, style: TextStyle(fontSize: 12.5, color: TeacherColors.muted(context))),
                Text(
                  value,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w600),
                ),
              ],
            ),
          ),
          Icon(Icons.expand_more, size: 20, color: TeacherColors.muted(context)),
        ],
      ),
    );
    return Material(
      color: TeacherColors.cell(context),
      borderRadius: BorderRadius.circular(16),
      clipBehavior: Clip.antiAlias,
      child: onTap == null ? body : InkWell(onTap: onTap, child: body),
    );
  }
}

class _StudentMarkRow extends ConsumerWidget {
  const _StudentMarkRow({required this.student, required this.status, required this.onChanged});

  final RosterStudent student;
  final String? status;
  final ValueChanged<String> onChanged;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(stringsProvider);
    final other = s.lang == 'ar' ? student.fullNameEn : student.fullNameAr;
    Color colorOf(String st) => switch (st) {
      'PRESENT' => TeacherColors.success(context),
      'LATE' => TeacherColors.warning(context),
      'ABSENT' => TeacherColors.danger(context),
      _ => TeacherColors.tint(context),
    };
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 12, 16, 12),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              InitialsAvatar(name: student.fullNameEn, size: 32),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      student.name(s.lang),
                      style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w600),
                    ),
                    if (other.trim().isNotEmpty)
                      Text(
                        other,
                        style: TextStyle(fontSize: 14, color: TeacherColors.muted(context)),
                      ),
                  ],
                ),
              ),
            ],
          ),
          const SizedBox(height: 9),
          Container(
            padding: const EdgeInsets.all(2),
            decoration: BoxDecoration(
              color: TeacherColors.fill(context),
              borderRadius: BorderRadius.circular(10),
            ),
            child: Row(
              children: [
                for (final st in _statuses)
                  Expanded(
                    child: Semantics(
                      selected: status == st,
                      button: true,
                      child: Material(
                        color: status == st ? colorOf(st) : Colors.transparent,
                        borderRadius: BorderRadius.circular(8),
                        child: InkWell(
                          borderRadius: BorderRadius.circular(8),
                          onTap: () => onChanged(st),
                          child: Padding(
                            padding: const EdgeInsets.symmetric(vertical: 7),
                            child: Text(
                              s.t('attendance.status.$st'),
                              textAlign: TextAlign.center,
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: TextStyle(
                                fontSize: 13,
                                fontWeight: status == st ? FontWeight.w600 : FontWeight.w500,
                                color: status == st ? Colors.white : TeacherColors.muted(context),
                              ),
                            ),
                          ),
                        ),
                      ),
                    ),
                  ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}
