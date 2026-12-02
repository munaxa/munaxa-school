import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../data/teacher/teacher_api.dart';
import '../../l10n/formats.dart';
import '../../l10n/strings.dart';
import '../shell/dashboard_widgets.dart';
import 'teacher_providers.dart';

const _statuses = ['HANDED_IN', 'LATE', 'MISSING', 'EXCUSED'];

/// Who handed in one homework. The teacher marks each student; when they save, the parents of a
/// student newly marked missing get one message (the server sends it, in English and Arabic).
class TeacherHandInsScreen extends ConsumerStatefulWidget {
  const TeacherHandInsScreen({super.key, required this.homework});

  final TeacherHomework homework;

  @override
  ConsumerState<TeacherHandInsScreen> createState() => _TeacherHandInsScreenState();
}

class _TeacherHandInsScreenState extends ConsumerState<TeacherHandInsScreen> {
  /// Changes made on this screen, not yet saved.
  final Map<String, String> _changes = {};
  bool _saving = false;

  Future<void> _save() async {
    if (_changes.isEmpty) return;
    setState(() => _saving = true);
    final messenger = ScaffoldMessenger.of(context);
    final s = ref.read(stringsProvider);
    try {
      final told = await ref
          .read(teacherApiProvider)
          .saveHandIns(widget.homework.id, Map.of(_changes));
      _changes.clear();
      ref.invalidate(homeworkHandInsProvider(widget.homework.id));
      messenger.showSnackBar(
        SnackBar(
          content: Text(
            told > 0 ? s.f('handIn.saved', {'n': '$told'}) : s.t('handIn.savedNoParents'),
          ),
        ),
      );
    } catch (_) {
      messenger.showSnackBar(SnackBar(content: Text(s.t('teacher.saveFailed'))));
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final s = ref.watch(stringsProvider);
    final f = ref.watch(formatsProvider);
    final hw = widget.homework;
    final async = ref.watch(homeworkHandInsProvider(hw.id));

    return Scaffold(
      appBar: AppBar(title: Text(s.t('handIn.title'))),
      body: async.when(
        loading: () => const AsyncSection(loading: true, error: null, child: SizedBox()),
        error: (e, _) => AsyncSection(
          loading: false,
          error: e,
          onRetry: () => ref.invalidate(homeworkHandInsProvider(hw.id)),
          child: const SizedBox(),
        ),
        data: (data) {
          String? statusOf(HandInRow r) => _changes[r.student.id] ?? r.handIn;
          final marked = data.students.where((r) => statusOf(r) != null).length;
          return ListView(
            padding: const EdgeInsets.fromLTRB(16, 16, 16, 96),
            children: [
              Text(hw.title, style: Theme.of(context).textTheme.titleMedium),
              Text(
                '${hw.subject} · ${s.t('teacher.due')} ${f.isoDate(hw.dueDate)}',
                style: Theme.of(context).textTheme.bodySmall,
              ),
              const SizedBox(height: 12),
              Card(
                color: Theme.of(context).colorScheme.secondaryContainer,
                child: ListTile(
                  leading: Icon(
                    data.canMarkMissing ? Icons.notifications_active_outlined : Icons.schedule,
                  ),
                  title: Text(
                    data.canMarkMissing ? s.t('handIn.parentsTold') : s.t('handIn.notDueYet'),
                  ),
                ),
              ),
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Text(
                    s.f('handIn.marked', {'n': '$marked', 'total': '${data.students.length}'}),
                    style: Theme.of(context).textTheme.bodySmall,
                  ),
                  TextButton(
                    onPressed: () => setState(() {
                      for (final r in data.students) {
                        if (statusOf(r) == null) _changes[r.student.id] = 'HANDED_IN';
                      }
                    }),
                    child: Text(s.t('handIn.allHandedIn')),
                  ),
                ],
              ),
              if (data.students.isEmpty)
                Padding(
                  padding: const EdgeInsets.all(24),
                  child: Text(s.t('empty.noStudents'), textAlign: TextAlign.center),
                ),
              for (final r in data.students)
                Card(
                  child: Padding(
                    padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Row(
                          children: [
                            Expanded(
                              child: Text(
                                r.student.name(s.lang),
                                style: Theme.of(context).textTheme.titleSmall,
                              ),
                            ),
                            if (r.parentNotified)
                              Chip(
                                visualDensity: VisualDensity.compact,
                                avatar: const Icon(Icons.mark_email_read_outlined, size: 16),
                                label: Text(s.t('handIn.parentNotified')),
                              ),
                          ],
                        ),
                        const SizedBox(height: 8),
                        Wrap(
                          spacing: 8,
                          runSpacing: 4,
                          children: [
                            for (final st in _statuses)
                              ChoiceChip(
                                label: Text(s.t('handIn.$st')),
                                selected: statusOf(r) == st,
                                onSelected: st == 'MISSING' && !data.canMarkMissing
                                    ? null
                                    : (_) => setState(() => _changes[r.student.id] = st),
                              ),
                          ],
                        ),
                      ],
                    ),
                  ),
                ),
            ],
          );
        },
      ),
      bottomNavigationBar: _changes.isEmpty
          ? null
          : SafeArea(
              child: Padding(
                padding: const EdgeInsets.all(12),
                child: FilledButton(
                  onPressed: _saving ? null : _save,
                  child: Text(
                    _saving ? s.t('auth.saving') : '${s.t('teacher.save')} (${_changes.length})',
                  ),
                ),
              ),
            ),
    );
  }
}
