import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../data/teacher/teacher_api.dart';
import '../../l10n/strings.dart';
import '../shell/dashboard_widgets.dart';
import 'teacher_providers.dart';

/// Grades for one class: the assessments already entered (in the teacher's subjects) and a sheet
/// to enter or correct one assessment for the whole class. The server saves all or nothing.
class TeacherGradesPanel extends ConsumerWidget {
  const TeacherGradesPanel({super.key, required this.teacherClass});

  final TeacherClass teacherClass;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(stringsProvider);
    final id = teacherClass.sectionId;
    final grades = ref.watch(classGradesProvider(id));

    Future<void> openEntry(ClassGrades data, {String? subject, String? assessment}) async {
      final saved = await Navigator.of(context).push<bool>(
        MaterialPageRoute(
          builder: (_) => _GradeEntryScreen(
            teacherClass: teacherClass,
            data: data,
            subject: subject,
            assessment: assessment,
          ),
        ),
      );
      if (saved == true) ref.invalidate(classGradesProvider(id));
    }

    return grades.when(
      loading: () => const AsyncSection(loading: true, error: null, child: SizedBox()),
      error: (e, _) => AsyncSection(
        loading: false,
        error: e,
        onRetry: () => ref.invalidate(classGradesProvider(id)),
        child: const SizedBox(),
      ),
      data: (data) => Scaffold(
        floatingActionButton: FloatingActionButton.extended(
          onPressed: data.students.isEmpty ? null : () => openEntry(data),
          icon: const Icon(Icons.add),
          label: Text(s.t('teacher.newAssessment')),
        ),
        body: RefreshIndicator(
          onRefresh: () async => ref.invalidate(classGradesProvider(id)),
          child: ListView(
            padding: const EdgeInsets.fromLTRB(16, 16, 16, 96),
            children: [
              if (data.assessments.isEmpty)
                Padding(
                  padding: const EdgeInsets.all(24),
                  child: Text(s.t('grades.empty'), textAlign: TextAlign.center),
                ),
              for (final a in data.assessments)
                Card(
                  child: ListTile(
                    title: Text(a.assessment),
                    subtitle: Text(
                      '${a.subject} · ${data.records.where((r) => r.subject == a.subject && r.assessment == a.assessment).length}/${data.students.length}',
                    ),
                    trailing: const Icon(Icons.edit_outlined),
                    onTap: () => openEntry(data, subject: a.subject, assessment: a.assessment),
                  ),
                ),
            ],
          ),
        ),
      ),
    );
  }
}

class _GradeEntryScreen extends ConsumerStatefulWidget {
  const _GradeEntryScreen({
    required this.teacherClass,
    required this.data,
    this.subject,
    this.assessment,
  });

  final TeacherClass teacherClass;
  final ClassGrades data;
  final String? subject;
  final String? assessment;

  @override
  ConsumerState<_GradeEntryScreen> createState() => _GradeEntryScreenState();
}

class _GradeEntryScreenState extends ConsumerState<_GradeEntryScreen> {
  late final TextEditingController _assessment = TextEditingController(
    text: widget.assessment ?? '',
  );
  late final TextEditingController _subjectText = TextEditingController(text: widget.subject ?? '');
  late final TextEditingController _max = TextEditingController(text: _initialMax());
  late final Map<String, TextEditingController> _scores = {
    for (final st in widget.data.students) st.id: TextEditingController(text: _initialScore(st.id)),
  };
  String? _subject;
  bool _saving = false;

  List<GradeItem> get _existing => widget.data.records
      .where((r) => r.subject == widget.subject && r.assessment == widget.assessment)
      .toList();

  String _initialMax() {
    final e = _existing;
    return e.isEmpty ? '100' : _fmt(e.first.maxScore);
  }

  String _initialScore(String studentId) {
    for (final r in _existing) {
      if (r.studentId == studentId) return _fmt(r.score);
    }
    return '';
  }

  static String _fmt(double v) => v == v.roundToDouble() ? v.toInt().toString() : v.toString();

  @override
  void dispose() {
    _assessment.dispose();
    _subjectText.dispose();
    _max.dispose();
    for (final c in _scores.values) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _save() async {
    final s = ref.read(stringsProvider);
    final messenger = ScaffoldMessenger.of(context);
    final subject = (_subject ?? _subjectText.text).trim();
    final assessment = _assessment.text.trim();
    final max = double.tryParse(_max.text.trim());
    if (subject.isEmpty || assessment.isEmpty || max == null || max <= 0) {
      messenger.showSnackBar(SnackBar(content: Text(s.t('teacher.fillAssessment'))));
      return;
    }
    final scores = <String, double>{};
    for (final e in _scores.entries) {
      final raw = e.value.text.trim();
      if (raw.isEmpty) continue;
      final v = double.tryParse(raw);
      if (v == null || v < 0 || v > max) {
        messenger.showSnackBar(SnackBar(content: Text(s.t('teacher.scoreRange'))));
        return;
      }
      scores[e.key] = v;
    }
    if (scores.isEmpty) {
      messenger.showSnackBar(SnackBar(content: Text(s.t('teacher.enterAScore'))));
      return;
    }
    setState(() => _saving = true);
    final navigator = Navigator.of(context);
    try {
      final saved = await ref
          .read(teacherApiProvider)
          .saveGrades(
            sectionId: widget.teacherClass.sectionId,
            subject: subject,
            assessment: assessment,
            maxScore: max,
            scores: scores,
          );
      messenger.showSnackBar(SnackBar(content: Text('${s.t('teacher.gradesSaved')} ($saved)')));
      navigator.pop(true);
    } catch (_) {
      messenger.showSnackBar(SnackBar(content: Text(s.t('teacher.saveFailed'))));
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final s = ref.watch(stringsProvider);
    final choices = subjectChoices(widget.teacherClass, s.lang);
    final editing = widget.assessment != null;
    final useDropdown = !editing && !widget.teacherClass.anySubject && choices.isNotEmpty;
    if (useDropdown) _subject ??= choices.first;
    if (editing) _subject = widget.subject;

    return Scaffold(
      appBar: AppBar(title: Text(editing ? widget.assessment! : s.t('teacher.newAssessment'))),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          if (!editing) ...[
            if (useDropdown)
              DropdownButtonFormField<String>(
                initialValue: _subject,
                decoration: InputDecoration(
                  labelText: s.t('teacher.subject'),
                  border: const OutlineInputBorder(),
                ),
                items: [for (final c in choices) DropdownMenuItem(value: c, child: Text(c))],
                onChanged: (v) => setState(() => _subject = v),
              )
            else
              TextField(
                controller: _subjectText,
                decoration: InputDecoration(
                  labelText: s.t('teacher.subject'),
                  border: const OutlineInputBorder(),
                ),
              ),
            const SizedBox(height: 12),
            TextField(
              controller: _assessment,
              decoration: InputDecoration(
                labelText: s.t('teacher.assessment'),
                hintText: s.t('teacher.assessmentHint'),
                border: const OutlineInputBorder(),
              ),
            ),
            const SizedBox(height: 12),
          ] else
            Padding(
              padding: const EdgeInsets.only(bottom: 12),
              child: Text(widget.subject ?? '', style: Theme.of(context).textTheme.titleMedium),
            ),
          TextField(
            controller: _max,
            keyboardType: const TextInputType.numberWithOptions(decimal: true),
            decoration: InputDecoration(
              labelText: s.t('teacher.maxScore'),
              border: const OutlineInputBorder(),
            ),
          ),
          const SizedBox(height: 16),
          for (final st in widget.data.students)
            Padding(
              padding: const EdgeInsets.only(bottom: 8),
              child: Row(
                children: [
                  Expanded(child: Text(st.name(s.lang))),
                  SizedBox(
                    width: 96,
                    child: TextField(
                      controller: _scores[st.id],
                      textAlign: TextAlign.center,
                      keyboardType: const TextInputType.numberWithOptions(decimal: true),
                      decoration: const InputDecoration(
                        isDense: true,
                        border: OutlineInputBorder(),
                      ),
                    ),
                  ),
                ],
              ),
            ),
        ],
      ),
      bottomNavigationBar: SafeArea(
        child: Padding(
          padding: const EdgeInsets.all(12),
          child: FilledButton(
            onPressed: _saving ? null : _save,
            child: Text(_saving ? s.t('auth.saving') : s.t('teacher.saveGrades')),
          ),
        ),
      ),
    );
  }
}
