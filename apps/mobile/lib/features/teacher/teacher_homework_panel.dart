import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../data/teacher/teacher_api.dart';
import '../../l10n/formats.dart';
import '../../l10n/strings.dart';
import '../shell/dashboard_widgets.dart';
import 'teacher_hand_ins_screen.dart';
import 'teacher_providers.dart';

/// Homework for one class: the list, and setting new homework in a subject the teacher teaches.
/// Only homework the teacher set can be removed (the server enforces the same rule).
class TeacherHomeworkPanel extends ConsumerWidget {
  const TeacherHomeworkPanel({super.key, required this.teacherClass});

  final TeacherClass teacherClass;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(stringsProvider);
    final f = ref.watch(formatsProvider);
    final id = teacherClass.sectionId;
    final homework = ref.watch(classHomeworkProvider(id));

    return Scaffold(
      floatingActionButton: FloatingActionButton.extended(
        onPressed: () async {
          final created = await showModalBottomSheet<bool>(
            context: context,
            isScrollControlled: true,
            builder: (_) => _NewHomeworkSheet(teacherClass: teacherClass),
          );
          if (created == true) ref.invalidate(classHomeworkProvider(id));
        },
        icon: const Icon(Icons.add),
        label: Text(s.t('teacher.setHomework')),
      ),
      body: RefreshIndicator(
        onRefresh: () async => ref.invalidate(classHomeworkProvider(id)),
        child: homework.when(
          loading: () => ListView(
            children: const [AsyncSection(loading: true, error: null, child: SizedBox())],
          ),
          error: (e, _) => ListView(
            children: [
              AsyncSection(
                loading: false,
                error: e,
                onRetry: () => ref.invalidate(classHomeworkProvider(id)),
                child: const SizedBox(),
              ),
            ],
          ),
          data: (items) => ListView(
            padding: const EdgeInsets.fromLTRB(16, 16, 16, 96),
            children: [
              if (items.isEmpty)
                Padding(
                  padding: const EdgeInsets.all(24),
                  child: Text(s.t('teacher.noHomework'), textAlign: TextAlign.center),
                ),
              for (final h in items)
                Card(
                  child: ListTile(
                    onTap: () => Navigator.of(context).push(
                      MaterialPageRoute<void>(
                        builder: (_) => TeacherHandInsScreen(homework: h),
                      ),
                    ),
                    title: Text(h.title),
                    subtitle: Text(
                      [
                        h.subject,
                        '${s.t('teacher.due')} ${f.isoDate(h.dueDate)}',
                        if (h.description != null && h.description!.isNotEmpty) h.description!,
                      ].join(' · '),
                    ),
                    trailing: h.mine
                        ? IconButton(
                            tooltip: s.t('teacher.remove'),
                            icon: const Icon(Icons.delete_outline),
                            onPressed: () async {
                              final messenger = ScaffoldMessenger.of(context);
                              try {
                                await ref.read(teacherApiProvider).deleteHomework(h.id);
                                ref.invalidate(classHomeworkProvider(id));
                              } catch (_) {
                                messenger.showSnackBar(
                                  SnackBar(content: Text(s.t('teacher.saveFailed'))),
                                );
                              }
                            },
                          )
                        : null,
                  ),
                ),
            ],
          ),
        ),
      ),
    );
  }
}

class _NewHomeworkSheet extends ConsumerStatefulWidget {
  const _NewHomeworkSheet({required this.teacherClass});

  final TeacherClass teacherClass;

  @override
  ConsumerState<_NewHomeworkSheet> createState() => _NewHomeworkSheetState();
}

class _NewHomeworkSheetState extends ConsumerState<_NewHomeworkSheet> {
  final _title = TextEditingController();
  final _details = TextEditingController();
  final _subjectText = TextEditingController();
  String? _subject;
  DateTime _due = DateTime.now().add(const Duration(days: 1));
  bool _saving = false;

  @override
  void dispose() {
    _title.dispose();
    _details.dispose();
    _subjectText.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    final s = ref.read(stringsProvider);
    final subject = (_subject ?? _subjectText.text).trim();
    if (_title.text.trim().isEmpty || subject.isEmpty) {
      ScaffoldMessenger.of(
        context,
      ).showSnackBar(SnackBar(content: Text(s.t('teacher.fillTitleSubject'))));
      return;
    }
    setState(() => _saving = true);
    final navigator = Navigator.of(context);
    final messenger = ScaffoldMessenger.of(context);
    try {
      await ref
          .read(teacherApiProvider)
          .createHomework(
            sectionId: widget.teacherClass.sectionId,
            subject: subject,
            title: _title.text.trim(),
            description: _details.text.trim(),
            dueDate: _due,
          );
      navigator.pop(true);
    } catch (_) {
      messenger.showSnackBar(SnackBar(content: Text(s.t('teacher.saveFailed'))));
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final s = ref.watch(stringsProvider);
    final f = ref.watch(formatsProvider);
    final choices = subjectChoices(widget.teacherClass, s.lang);
    _subject ??= choices.isNotEmpty && !widget.teacherClass.anySubject ? choices.first : null;

    return Padding(
      padding: EdgeInsets.fromLTRB(16, 16, 16, MediaQuery.of(context).viewInsets.bottom + 16),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(s.t('teacher.setHomework'), style: Theme.of(context).textTheme.titleMedium),
          const SizedBox(height: 12),
          if (widget.teacherClass.anySubject || choices.isEmpty)
            TextField(
              controller: _subjectText,
              decoration: InputDecoration(
                labelText: s.t('teacher.subject'),
                border: const OutlineInputBorder(),
              ),
            )
          else
            DropdownButtonFormField<String>(
              initialValue: _subject,
              decoration: InputDecoration(
                labelText: s.t('teacher.subject'),
                border: const OutlineInputBorder(),
              ),
              items: [for (final c in choices) DropdownMenuItem(value: c, child: Text(c))],
              onChanged: (v) => setState(() => _subject = v),
            ),
          const SizedBox(height: 12),
          TextField(
            controller: _title,
            maxLength: 200,
            decoration: InputDecoration(
              labelText: s.t('teacher.homeworkTitle'),
              border: const OutlineInputBorder(),
            ),
          ),
          TextField(
            controller: _details,
            maxLength: 2000,
            maxLines: 3,
            decoration: InputDecoration(
              labelText: s.t('teacher.details'),
              border: const OutlineInputBorder(),
            ),
          ),
          OutlinedButton.icon(
            onPressed: () async {
              final picked = await showDatePicker(
                context: context,
                initialDate: _due,
                firstDate: DateTime.now().subtract(const Duration(days: 1)),
                lastDate: DateTime.now().add(const Duration(days: 365)),
              );
              if (picked != null) setState(() => _due = picked);
            },
            icon: const Icon(Icons.event, size: 16),
            label: Text('${s.t('teacher.due')} ${f.date(_due)}'),
          ),
          const SizedBox(height: 12),
          FilledButton(
            onPressed: _saving ? null : _save,
            child: Text(_saving ? s.t('auth.saving') : s.t('teacher.save')),
          ),
        ],
      ),
    );
  }
}
