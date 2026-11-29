import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../l10n/formats.dart';
import '../../l10n/strings.dart';
import '../attendance/attendance_controller.dart';
import '../shell/dashboard_widgets.dart';
import 'teacher_providers.dart';

const _statuses = ['PRESENT', 'LATE', 'ABSENT', 'EXCUSED'];
const _statusLabels = {'PRESENT': 'P', 'LATE': 'L', 'ABSENT': 'A', 'EXCUSED': 'E'};

/// Attendance for one of the teacher's own classes: pick date + period, mark the roster, and save
/// through the offline-first queue (optimistic; synced on reconnect; the server bulk endpoint is
/// idempotent and refuses classes the teacher does not teach).
class TeacherAttendancePanel extends ConsumerStatefulWidget {
  const TeacherAttendancePanel({super.key, required this.sectionId, this.initialPeriod});

  final String sectionId;
  final int? initialPeriod;

  @override
  ConsumerState<TeacherAttendancePanel> createState() => _TeacherAttendancePanelState();
}

class _TeacherAttendancePanelState extends ConsumerState<TeacherAttendancePanel> {
  DateTime _date = DateTime.now();
  late int _period = widget.initialPeriod ?? 1;
  final Map<String, String> _marks = {};
  bool _saving = false;

  String get _dateIso => _date.toIso8601String().substring(0, 10);

  Future<void> _pickDate() async {
    final picked = await showDatePicker(
      context: context,
      initialDate: _date,
      firstDate: DateTime.now().subtract(const Duration(days: 60)),
      lastDate: DateTime.now().add(const Duration(days: 1)),
    );
    if (picked != null) {
      setState(() {
        _date = picked;
        _marks.clear();
      });
    }
  }

  Future<void> _save() async {
    final sectionId = widget.sectionId;
    if (_marks.isEmpty) return;
    setState(() => _saving = true);
    final messenger = ScaffoldMessenger.of(context);
    final strings = ref.read(stringsProvider);
    try {
      await ref
          .read(attendanceControllerProvider.notifier)
          .markMany(
            sectionId: sectionId,
            date: _dateIso,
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
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final pending = ref.watch(attendanceControllerProvider);
    final s = ref.watch(stringsProvider);
    final f = ref.watch(formatsProvider);

    return Scaffold(
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          if (pending > 0)
            Card(
              color: Theme.of(context).colorScheme.secondaryContainer,
              child: ListTile(
                leading: const Icon(Icons.cloud_off),
                title: Text('$pending ${s.t('class.pendingSync')}'),
                trailing: TextButton(
                  onPressed: () => ref.read(attendanceControllerProvider.notifier).sync(),
                  child: Text(s.t('common.syncNow')),
                ),
              ),
            ),
          Row(
            children: [
              Expanded(
                child: OutlinedButton.icon(
                  onPressed: _pickDate,
                  icon: const Icon(Icons.calendar_today, size: 16),
                  label: Text(f.date(_date)),
                ),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: DropdownButtonFormField<int>(
                  initialValue: _period,
                  decoration: InputDecoration(
                    labelText: s.t('class.period'),
                    border: const OutlineInputBorder(),
                  ),
                  items: [
                    for (var p = 1; p <= 8; p++) DropdownMenuItem(value: p, child: Text('P$p')),
                  ],
                  onChanged: (v) => setState(() {
                    _period = v ?? 1;
                    _marks.clear();
                  }),
                ),
              ),
            ],
          ),
          const SizedBox(height: 16),
          _Roster(
            sectionId: widget.sectionId,
            marks: _marks,
            onChanged: (studentId, status) => setState(() => _marks[studentId] = status),
            onMarkAll: (ids) => setState(() {
              for (final id in ids) {
                _marks[id] = 'PRESENT';
              }
            }),
          ),
        ],
      ),
      bottomNavigationBar: _marks.isEmpty
          ? null
          : SafeArea(
              child: Padding(
                padding: const EdgeInsets.all(12),
                child: FilledButton(
                  onPressed: _saving ? null : _save,
                  child: Text(
                    _saving ? s.t('auth.saving') : '${s.t('class.save')} (${_marks.length})',
                  ),
                ),
              ),
            ),
    );
  }
}

class _Roster extends ConsumerWidget {
  const _Roster({
    required this.sectionId,
    required this.marks,
    required this.onChanged,
    required this.onMarkAll,
  });

  final String sectionId;
  final Map<String, String> marks;
  final void Function(String studentId, String status) onChanged;
  final void Function(List<String> studentIds) onMarkAll;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final rosterAsync = ref.watch(classRosterProvider(sectionId));
    final strings = ref.watch(stringsProvider);
    return rosterAsync.when(
      loading: () => const AsyncSection(loading: true, error: null, child: SizedBox()),
      error: (e, _) => AsyncSection(
        loading: false,
        error: e,
        onRetry: () => ref.invalidate(classRosterProvider(sectionId)),
        child: const SizedBox(),
      ),
      data: (students) {
        if (students.isEmpty) {
          return Padding(
            padding: const EdgeInsets.all(24),
            child: Text(strings.t('empty.noStudents')),
          );
        }
        return Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Text(
                  '${marks.length}/${students.length} ${strings.t('class.marked')}',
                  style: Theme.of(context).textTheme.bodySmall,
                ),
                TextButton(
                  onPressed: () => onMarkAll(students.map((s) => s.id).toList()),
                  child: Text(strings.t('class.markAllPresent')),
                ),
              ],
            ),
            for (final s in students)
              Card(
                child: Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(s.fullNameEn, style: Theme.of(context).textTheme.titleSmall),
                      Text(s.fullNameAr, style: Theme.of(context).textTheme.bodySmall),
                      const SizedBox(height: 8),
                      SegmentedButton<String>(
                        showSelectedIcon: false,
                        emptySelectionAllowed: true,
                        segments: [
                          for (final st in _statuses)
                            ButtonSegment(value: st, label: Text(_statusLabels[st]!), tooltip: st),
                        ],
                        selected: marks.containsKey(s.id) ? {marks[s.id]!} : <String>{},
                        onSelectionChanged: (sel) {
                          if (sel.isNotEmpty) onChanged(s.id, sel.first);
                        },
                      ),
                    ],
                  ),
                ),
              ),
          ],
        );
      },
    );
  }
}
