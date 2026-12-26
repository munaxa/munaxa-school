import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../data/teacher/teacher_api.dart';
import '../../l10n/formats.dart';
import '../../l10n/strings.dart';
import 'teacher_hand_ins_screen.dart';
import 'teacher_providers.dart';
import 'teacher_today_screen.dart';
import 'teacher_ui.dart';

/// Homework for one class: a teal card to set new homework in a subject the teacher teaches,
/// then what is waiting to be checked, what is coming up and what came before. Only homework the
/// teacher set can be removed, after a confirmation (the server enforces the same rule).
class TeacherHomeworkPanel extends ConsumerWidget {
  const TeacherHomeworkPanel({super.key, required this.teacherClass});

  final TeacherClass teacherClass;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(stringsProvider);
    final id = teacherClass.sectionId;
    final homework = ref.watch(classHomeworkProvider(id));
    final classes = ref.watch(myClassesProvider).valueOrNull ?? [teacherClass];

    Future<void> create() async {
      final created = await showNewHomeworkSheet(context, teacherClass);
      if (created == true) {
        ref.invalidate(classHomeworkProvider(id));
        ref.invalidate(allHomeworkProvider);
      }
    }

    return RefreshIndicator(
      onRefresh: () async => ref.invalidate(classHomeworkProvider(id)),
      child: ListView(
        padding: const EdgeInsets.fromLTRB(16, 14, 16, 40),
        children: [
          LeadCard(
            label: s.t('teacher.setHomework'),
            line: s.t('teacher.homeworkWhoSees'),
            buttonLabel: s.t('teacher.new'),
            buttonIcon: Icons.add,
            onButton: create,
          ),
          ...homework.when(
            loading: () => const [
              Padding(
                padding: EdgeInsets.all(32),
                child: Center(child: CircularProgressIndicator()),
              ),
            ],
            error: (e, _) => [
              PanelNote(
                s.t('common.loadError'),
                retryLabel: s.t('common.retry'),
                onRetry: () => ref.invalidate(classHomeworkProvider(id)),
              ),
            ],
            data: (items) => homeworkSections(
              context: context,
              ref: ref,
              s: s,
              items: items,
              classes: classes,
              onChanged: () {
                ref.invalidate(classHomeworkProvider(id));
                ref.invalidate(allHomeworkProvider);
              },
            ),
          ),
        ],
      ),
    );
  }
}

/// Homework grouped as To check, Coming up and Earlier, each row opening its hand-ins.
List<Widget> homeworkSections({
  required BuildContext context,
  required WidgetRef ref,
  required AppStrings s,
  required List<TeacherHomework> items,
  required List<TeacherClass> classes,
  required VoidCallback onChanged,
}) {
  if (items.isEmpty) return [PanelNote(s.t('teacher.noHomework'))];
  final today = TeacherApi.isoDate(DateTime.now());
  String day(TeacherHomework h) => h.dueDate.length >= 10 ? h.dueDate.substring(0, 10) : h.dueDate;
  int size(String sectionId) =>
      classes.where((c) => c.sectionId == sectionId).firstOrNull?.studentCount ?? 0;
  final toCheck = items
      .where((h) => day(h).compareTo(today) <= 0 && h.mine && h.markedCount < size(h.sectionId))
      .toList();
  final coming = items.where((h) => day(h).compareTo(today) > 0).toList()
    ..sort((a, b) => day(a).compareTo(day(b)));
  final earlier = items.where((h) => !toCheck.contains(h) && !coming.contains(h)).take(20).toList();

  Widget row(TeacherHomework h, {bool progress = true}) => HomeworkRow(
    homework: h,
    classes: classes,
    showProgress: progress,
    onTap: () => Navigator.of(context)
        .push(MaterialPageRoute<void>(builder: (_) => TeacherHandInsScreen(homework: h)))
        .then((_) => onChanged()),
    onDelete: h.mine
        ? () async {
            final messenger = ScaffoldMessenger.of(context);
            if (!await confirmDelete(
              context,
              s,
              s.f('teacher.deleteHomeworkQ', {'title': h.title}),
            )) {
              return;
            }
            try {
              await ref.read(teacherApiProvider).deleteHomework(h.id);
              onChanged();
            } catch (_) {
              messenger.showSnackBar(SnackBar(content: Text(s.t('teacher.saveFailed'))));
            }
          }
        : null,
  );

  return [
    if (toCheck.isNotEmpty) ...[
      PanelSection(s.t('teacher.toCheck')),
      PanelGroup(indent: 66, children: [for (final h in toCheck) row(h)]),
    ],
    if (coming.isNotEmpty) ...[
      PanelSection(s.t('teacher.comingUp')),
      PanelGroup(indent: 66, children: [for (final h in coming) row(h, progress: false)]),
    ],
    if (earlier.isNotEmpty) ...[
      PanelSection(s.t('teacher.earlier')),
      PanelGroup(indent: 66, children: [for (final h in earlier) row(h)]),
    ],
  ];
}

/// Opens the sheet to set homework in [teacherClass]; true when homework was created.
Future<bool?> showNewHomeworkSheet(BuildContext context, TeacherClass teacherClass) =>
    showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      builder: (_) => _NewHomeworkSheet(teacherClass: teacherClass),
    );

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
