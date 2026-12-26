import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../data/teacher/teacher_api.dart';
import '../../l10n/strings.dart';
import 'teacher_providers.dart';
import 'teacher_ui.dart';

const _kinds = ['POSITIVE', 'NEGATIVE', 'NEUTRAL'];

/// Behaviour notes for one class: write a note about a student (only the student's parents read
/// it; students do not), and see the notes this teacher wrote in the last 30 days. A teacher can
/// delete only their own notes, after a confirmation (the server enforces the same rule).
class TeacherBehaviourPanel extends ConsumerWidget {
  const TeacherBehaviourPanel({super.key, required this.teacherClass});

  final TeacherClass teacherClass;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(stringsProvider);
    final id = teacherClass.sectionId;
    final notes = ref.watch(classBehaviourProvider(id));

    Future<void> write() async {
      final saved = await showModalBottomSheet<bool>(
        context: context,
        isScrollControlled: true,
        showDragHandle: true,
        builder: (_) => _NewNoteSheet(teacherClass: teacherClass),
      );
      if (saved == true) ref.invalidate(classBehaviourProvider(id));
    }

    return RefreshIndicator(
      onRefresh: () async => ref.invalidate(classBehaviourProvider(id)),
      child: ListView(
        padding: const EdgeInsets.fromLTRB(16, 14, 16, 40),
        children: [
          LeadCard(
            label: s.t('teacher.writeNote'),
            line: s.t('teacher.onlyParentsRead'),
            buttonLabel: s.t('teacher.new'),
            buttonIcon: Icons.add,
            onButton: write,
          ),
          PanelSection(s.t('teacher.myNotes')),
          ...notes.when(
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
                onRetry: () => ref.invalidate(classBehaviourProvider(id)),
              ),
            ],
            data: (items) => items.isEmpty
                ? [PanelNote(s.t('teacher.noNotes'))]
                : [
                    PanelGroup(
                      indent: 60,
                      children: [for (final n in items) _NoteRow(note: n, sectionId: id)],
                    ),
                  ],
          ),
        ],
      ),
    );
  }
}

class _NoteRow extends ConsumerWidget {
  const _NoteRow({required this.note, required this.sectionId});

  final BehaviourNote note;
  final String sectionId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(stringsProvider);
    final date = DateTime.tryParse(note.date);
    final tone = switch (note.type) {
      'POSITIVE' => StatusTone.good,
      'NEGATIVE' => StatusTone.warn,
      _ => StatusTone.neutral,
    };
    return PanelRow(
      leading: InitialsAvatar(name: note.student.fullNameEn, size: 32),
      title: note.student.name(s.lang),
      subtitle: [
        note.title,
        if (date != null) '${weekdayName(date, s.lang)}, ${shortDate(date, s.lang)}',
      ].join('\n'),
      trailing: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Column(
            crossAxisAlignment: CrossAxisAlignment.end,
            children: [
              StatusWord(s.t('behaviour.${note.type}'), tone: tone),
              if (note.points != 0)
                Padding(
                  padding: const EdgeInsets.only(top: 4),
                  child: Text(
                    note.points > 0 ? '+${note.points}' : '−${note.points.abs()}',
                    style: TextStyle(
                      fontSize: 13,
                      fontWeight: FontWeight.w600,
                      color: TeacherColors.muted(context),
                    ),
                  ),
                ),
            ],
          ),
          PopupMenuButton<String>(
            icon: Icon(Icons.more_horiz, color: TeacherColors.muted(context)),
            tooltip: s.t('teacher.more'),
            onSelected: (_) async {
              final messenger = ScaffoldMessenger.of(context);
              if (!await confirmDelete(context, s, s.t('teacher.deleteNoteQ'))) return;
              try {
                await ref.read(teacherApiProvider).deleteBehaviourNote(note.id);
                ref.invalidate(classBehaviourProvider(sectionId));
              } catch (_) {
                messenger.showSnackBar(SnackBar(content: Text(s.t('teacher.saveFailed'))));
              }
            },
            itemBuilder: (_) => [
              PopupMenuItem(
                value: 'delete',
                child: Text(
                  s.t('teacher.delete'),
                  style: TextStyle(color: TeacherColors.danger(context)),
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }
}

class _NewNoteSheet extends ConsumerStatefulWidget {
  const _NewNoteSheet({required this.teacherClass});

  final TeacherClass teacherClass;

  @override
  ConsumerState<_NewNoteSheet> createState() => _NewNoteSheetState();
}

class _NewNoteSheetState extends ConsumerState<_NewNoteSheet> {
  final _what = TextEditingController();
  String? _studentId;
  String _kind = 'POSITIVE';
  int _points = 0;
  bool _saving = false;

  @override
  void dispose() {
    _what.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    final s = ref.read(stringsProvider);
    final messenger = ScaffoldMessenger.of(context);
    final navigator = Navigator.of(context);
    if (_studentId == null || _what.text.trim().isEmpty) {
      messenger.showSnackBar(SnackBar(content: Text(s.t('teacher.fillNote'))));
      return;
    }
    setState(() => _saving = true);
    try {
      await ref
          .read(teacherApiProvider)
          .addBehaviourNote(
            studentId: _studentId!,
            type: _kind,
            title: _what.text.trim(),
            points: _points,
            date: DateTime.now(),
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
    final roster =
        ref.watch(classRosterProvider(widget.teacherClass.sectionId)).valueOrNull ??
        const <RosterStudent>[];
    InputDecoration field(String label) => InputDecoration(
      labelText: label,
      filled: true,
      fillColor: TeacherColors.fill(context),
      border: OutlineInputBorder(
        borderRadius: BorderRadius.circular(14),
        borderSide: BorderSide.none,
      ),
    );
    return Padding(
      padding: EdgeInsets.fromLTRB(16, 0, 16, MediaQuery.viewInsetsOf(context).bottom + 16),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(
            s.t('teacher.writeNote'),
            style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w700),
          ),
          const SizedBox(height: 4),
          Text(
            s.t('teacher.onlyParentsRead'),
            style: TextStyle(color: TeacherColors.muted(context)),
          ),
          const SizedBox(height: 14),
          DropdownButtonFormField<String>(
            initialValue: _studentId,
            isExpanded: true,
            decoration: field(s.t('teacher.student')),
            items: [
              for (final st in roster) DropdownMenuItem(value: st.id, child: Text(st.name(s.lang))),
            ],
            onChanged: (v) => setState(() => _studentId = v),
          ),
          const SizedBox(height: 12),
          SegmentedButton<String>(
            showSelectedIcon: false,
            segments: [
              for (final k in _kinds) ButtonSegment(value: k, label: Text(s.t('behaviour.$k'))),
            ],
            selected: {_kind},
            onSelectionChanged: (v) => setState(() => _kind = v.first),
          ),
          const SizedBox(height: 12),
          TextField(
            controller: _what,
            maxLength: 200,
            decoration: field(s.t('teacher.whatHappened')),
          ),
          Row(
            children: [
              Text(
                s.t('teacher.points'),
                style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w600),
              ),
              const Spacer(),
              IconButton.filledTonal(
                tooltip: s.t('teacher.fewerPoints'),
                onPressed: _points > -10 ? () => setState(() => _points--) : null,
                icon: const Icon(Icons.remove),
              ),
              SizedBox(
                width: 48,
                child: Text(
                  _points > 0 ? '+$_points' : '$_points',
                  textAlign: TextAlign.center,
                  style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700),
                ),
              ),
              IconButton.filledTonal(
                tooltip: s.t('teacher.morePoints'),
                onPressed: _points < 10 ? () => setState(() => _points++) : null,
                icon: const Icon(Icons.add),
              ),
            ],
          ),
          const SizedBox(height: 14),
          FilledButton(
            onPressed: _saving ? null : _save,
            style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(48)),
            child: Text(_saving ? s.t('auth.saving') : s.t('teacher.save')),
          ),
        ],
      ),
    );
  }
}
