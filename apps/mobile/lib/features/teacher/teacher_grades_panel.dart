import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../data/teacher/teacher_api.dart';
import '../../l10n/strings.dart';
import 'teacher_providers.dart';
import 'teacher_ui.dart';

/// Marks for one class, as Munaxa School keeps them.
///
/// When the school set the exams for this class's grade (Settings > Exams), the teacher picks the
/// subject and semester and enters each switched-on exam, out of the maximum the school set; the
/// server names the mark. Otherwise the teacher names each mark and sets its "out of" number.
/// The server saves all or nothing.
class TeacherGradesPanel extends ConsumerStatefulWidget {
  const TeacherGradesPanel({super.key, required this.teacherClass});

  final TeacherClass teacherClass;

  @override
  ConsumerState<TeacherGradesPanel> createState() => _TeacherGradesPanelState();
}

/// Grades of one class in one semester (null: the server's default).
final _gradesProvider = FutureProvider.autoDispose.family<ClassGrades, (String, String?)>((
  ref,
  key,
) {
  return ref.watch(teacherApiProvider).grades(key.$1, semesterId: key.$2);
});

String _fmt(double v) => v == v.roundToDouble() ? v.toInt().toString() : v.toString();

class _TeacherGradesPanelState extends ConsumerState<TeacherGradesPanel> {
  String? _semesterId;
  String? _subject;

  @override
  Widget build(BuildContext context) {
    final s = ref.watch(stringsProvider);
    final c = widget.teacherClass;
    final key = (c.sectionId, _semesterId);
    final grades = ref.watch(_gradesProvider(key));

    Future<void> openEntry(
      ClassGrades data, {
      required String? subject,
      String? assessment,
      GradeExam? exam,
    }) async {
      final saved = await Navigator.of(context).push<bool>(
        MaterialPageRoute(
          builder: (_) => _MarkEntryScreen(
            teacherClass: c,
            data: data,
            subject: subject,
            assessment: assessment,
            exam: exam,
            semesterId: _semesterId ?? data.currentSemesterId,
          ),
        ),
      );
      if (saved == true) {
        ref.invalidate(_gradesProvider(key));
        ref.invalidate(classGradesProvider(c.sectionId));
      }
    }

    return grades.when(
      loading: () => const Center(child: CircularProgressIndicator()),
      error: (e, _) => ListView(
        children: [
          PanelNote(
            s.t('common.loadError'),
            retryLabel: s.t('common.retry'),
            onRetry: () => ref.invalidate(_gradesProvider(key)),
          ),
        ],
      ),
      data: (data) {
        final choices = subjectChoices(c, s.lang);
        final recordSubjects = data.records.map((r) => r.subject).toSet().toList();
        final subjects = choices.isNotEmpty ? choices : recordSubjects;
        final subject = subjects.contains(_subject) ? _subject : subjects.firstOrNull;
        final children = <Widget>[];

        if (subjects.length > 1) {
          children.add(
            _Segmented(
              labels: subjects,
              index: subjects.indexOf(subject ?? ''),
              onSelected: (i) => setState(() => _subject = subjects[i]),
            ),
          );
          children.add(const SizedBox(height: 10));
        }

        final exams = data.exams;
        if (exams != null) {
          final semesterId = _semesterId ?? data.currentSemesterId;
          final semesters = [...data.semesters]..sort((a, b) => a.sequence.compareTo(b.sequence));
          if (semesters.length > 1) {
            children.add(
              _Segmented(
                labels: [for (final x in semesters) x.name],
                index: semesters.indexWhere((x) => x.id == semesterId),
                onSelected: (i) => setState(() => _semesterId = semesters[i].id),
              ),
            );
            children.add(const SizedBox(height: 10));
          }
          int entered(GradeExam e) => data.records
              .where((r) => r.examKind == e.kind && (subject == null || r.subject == subject))
              .length;
          final complete = exams
              .where((e) => data.students.isNotEmpty && entered(e) >= data.students.length)
              .length;
          children.add(
            LeadCard(
              label: [
                ?subject,
                semesters.where((x) => x.id == semesterId).firstOrNull?.name,
              ].join(' · '),
              value: '$complete',
              unit: s.f('teacher.ofExamsEntered', {'n': '${exams.length}'}),
              line: s.t('teacher.parentsSeeMarks'),
            ),
          );
          children.add(PanelSection(s.t('teacher.exams')));
          if (exams.isEmpty) {
            children.add(PanelNote(s.t('teacher.noExamsForGrade')));
          } else {
            children.add(
              PanelGroup(
                indent: 16,
                children: [
                  for (final e in exams)
                    PanelRow(
                      title: s.t('exam.${e.kind}'),
                      subtitle: s.f('teacher.outOf', {'n': _fmt(e.maxMark)}),
                      trailing: _EnteredWord(done: entered(e), total: data.students.length),
                      chevron: true,
                      onTap: data.students.isEmpty
                          ? null
                          : () => openEntry(data, subject: subject, exam: e),
                    ),
                ],
              ),
            );
          }
        } else {
          final assessments = data.assessments
              .where((a) => subject == null || a.subject == subject)
              .toList();
          children.add(
            LeadCard(
              label: s.t('teacher.enterMarks'),
              line: s.t('teacher.parentsSeeMarks'),
              buttonLabel: s.t('teacher.new'),
              buttonIcon: Icons.add,
              onButton: data.students.isEmpty ? null : () => openEntry(data, subject: subject),
            ),
          );
          children.add(PanelSection(s.t('teacher.marksEntered')));
          if (assessments.isEmpty) {
            children.add(PanelNote(s.t('grades.empty')));
          } else {
            children.add(
              PanelGroup(
                indent: 16,
                children: [
                  for (final a in assessments)
                    Builder(
                      builder: (context) {
                        final rows = data.records
                            .where((r) => r.subject == a.subject && r.assessment == a.assessment)
                            .toList();
                        return PanelRow(
                          title: a.assessment,
                          subtitle: [
                            a.subject,
                            if (rows.isNotEmpty)
                              s.f('teacher.outOf', {'n': _fmt(rows.first.maxScore)}),
                          ].join(' · '),
                          trailing: _EnteredWord(done: rows.length, total: data.students.length),
                          chevron: true,
                          onTap: () =>
                              openEntry(data, subject: a.subject, assessment: a.assessment),
                        );
                      },
                    ),
                ],
              ),
            );
          }
        }

        return RefreshIndicator(
          onRefresh: () async => ref.invalidate(_gradesProvider(key)),
          child: ListView(padding: const EdgeInsets.fromLTRB(16, 14, 16, 40), children: children),
        );
      },
    );
  }
}

class _EnteredWord extends ConsumerWidget {
  const _EnteredWord({required this.done, required this.total});

  final int done;
  final int total;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(stringsProvider);
    if (total > 0 && done >= total) {
      return StatusWord(s.t('teacher.allEntered'), tone: StatusTone.good, icon: Icons.check);
    }
    return StatusWord(
      done == 0
          ? s.t('teacher.notStarted')
          : s.f('teacher.nOfTotal', {'n': '$done', 'total': '$total'}),
      tone: done == 0 ? StatusTone.neutral : StatusTone.warn,
    );
  }
}

/// A calm segmented control (subjects, semesters).
class _Segmented extends StatelessWidget {
  const _Segmented({required this.labels, required this.index, required this.onSelected});

  final List<String> labels;
  final int index;
  final ValueChanged<int> onSelected;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.all(2),
      decoration: BoxDecoration(
        color: TeacherColors.fill(context),
        borderRadius: BorderRadius.circular(10),
      ),
      child: Row(
        children: [
          for (var i = 0; i < labels.length; i++)
            Expanded(
              child: Semantics(
                selected: i == index,
                button: true,
                child: Material(
                  color: i == index ? TeacherColors.cell(context) : Colors.transparent,
                  elevation: i == index ? 1 : 0,
                  borderRadius: BorderRadius.circular(8),
                  child: InkWell(
                    borderRadius: BorderRadius.circular(8),
                    onTap: () => onSelected(i),
                    child: Padding(
                      padding: const EdgeInsets.symmetric(vertical: 7, horizontal: 4),
                      child: Text(
                        labels[i],
                        textAlign: TextAlign.center,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(
                          fontSize: 13.5,
                          fontWeight: i == index ? FontWeight.w600 : FontWeight.w500,
                        ),
                      ),
                    ),
                  ),
                ),
              ),
            ),
        ],
      ),
    );
  }
}

/// Enter or correct one mark for the whole class.
class _MarkEntryScreen extends ConsumerStatefulWidget {
  const _MarkEntryScreen({
    required this.teacherClass,
    required this.data,
    this.subject,
    this.assessment,
    this.exam,
    this.semesterId,
  });

  final TeacherClass teacherClass;
  final ClassGrades data;
  final String? subject;
  final String? assessment;
  final GradeExam? exam;
  final String? semesterId;

  @override
  ConsumerState<_MarkEntryScreen> createState() => _MarkEntryScreenState();
}

class _MarkEntryScreenState extends ConsumerState<_MarkEntryScreen> {
  late final TextEditingController _assessment = TextEditingController(
    text: widget.assessment ?? '',
  );
  late final TextEditingController _subjectText = TextEditingController(text: widget.subject ?? '');
  late final TextEditingController _max = TextEditingController(text: _initialMax());
  late final Map<String, TextEditingController> _scores = {
    for (final st in widget.data.students) st.id: TextEditingController(text: _initialScore(st.id)),
  };
  bool _saving = false;

  List<GradeItem> get _existing => widget.data.records.where((r) {
    if (widget.subject != null && r.subject != widget.subject) return false;
    final exam = widget.exam;
    if (exam != null) return r.examKind == exam.kind;
    return widget.assessment != null && r.assessment == widget.assessment;
  }).toList();

  String _initialMax() {
    final exam = widget.exam;
    if (exam != null) return _fmt(exam.maxMark);
    final e = _existing;
    return e.isEmpty ? '100' : _fmt(e.first.maxScore);
  }

  String _initialScore(String studentId) {
    for (final r in _existing) {
      if (r.studentId == studentId) return _fmt(r.score);
    }
    return '';
  }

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
    final exam = widget.exam;
    final subject = (widget.subject ?? _subjectText.text).trim();
    final assessment = _assessment.text.trim();
    final max = exam?.maxMark ?? double.tryParse(_max.text.trim());
    if (subject.isEmpty || (exam == null && assessment.isEmpty) || max == null || max <= 0) {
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
            assessment: exam == null ? assessment : null,
            maxScore: exam == null ? max : null,
            examKind: exam?.kind,
            semesterId: widget.semesterId,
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
    final exam = widget.exam;
    final editing = widget.assessment != null;
    final title = exam != null
        ? s.t('exam.${exam.kind}')
        : (editing ? widget.assessment! : s.t('teacher.newMark'));
    final entered = _scores.values.where((c) => c.text.trim().isNotEmpty).length;
    InputDecoration field(String label, {String? hint}) => InputDecoration(
      labelText: label,
      hintText: hint,
      filled: true,
      fillColor: TeacherColors.cell(context),
      border: OutlineInputBorder(
        borderRadius: BorderRadius.circular(14),
        borderSide: BorderSide.none,
      ),
    );

    return Scaffold(
      backgroundColor: TeacherColors.page(context),
      appBar: AppBar(
        backgroundColor: TeacherColors.page(context),
        surfaceTintColor: Colors.transparent,
        title: Text(title),
      ),
      body: ListView(
        padding: const EdgeInsets.fromLTRB(16, 8, 16, 24),
        children: [
          if (widget.subject == null) ...[
            TextField(controller: _subjectText, decoration: field(s.t('teacher.subject'))),
            const SizedBox(height: 10),
          ],
          if (exam == null && !editing) ...[
            TextField(
              controller: _assessment,
              decoration: field(s.t('teacher.markFor'), hint: s.t('teacher.assessmentHint')),
            ),
            const SizedBox(height: 10),
          ],
          if (exam == null)
            TextField(
              controller: _max,
              keyboardType: const TextInputType.numberWithOptions(decimal: true),
              decoration: field(s.t('teacher.outOfLabel')),
            )
          else
            PanelGroup(
              children: [
                PanelRow(
                  title: [?widget.subject, title].join(' · '),
                  subtitle: s.f('teacher.outOf', {'n': _fmt(exam.maxMark)}),
                ),
              ],
            ),
          const SizedBox(height: 12),
          LeadCard(
            label: s.t('teacher.entered'),
            value: '$entered',
            unit: s.f('teacher.ofN', {'n': '${widget.data.students.length}'}),
            line: s.t('teacher.parentsSeeMarks'),
            buttonLabel: _saving ? s.t('auth.saving') : s.t('teacher.save'),
            busy: _saving,
            onButton: _save,
          ),
          PanelSection(s.t('teacher.studentsTitle')),
          PanelGroup(
            indent: 60,
            children: [
              for (final st in widget.data.students)
                PanelRow(
                  leading: InitialsAvatar(name: st.fullNameEn, size: 32),
                  title: st.name(s.lang),
                  subtitle: s.lang == 'ar' ? st.fullNameEn : st.fullNameAr,
                  trailing: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      SizedBox(
                        width: 66,
                        child: TextField(
                          controller: _scores[st.id],
                          onChanged: (_) => setState(() {}),
                          textAlign: TextAlign.center,
                          keyboardType: const TextInputType.numberWithOptions(decimal: true),
                          style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w700),
                          decoration: InputDecoration(
                            isDense: true,
                            hintText: '–',
                            filled: true,
                            fillColor: TeacherColors.fill(context),
                            border: OutlineInputBorder(
                              borderRadius: BorderRadius.circular(10),
                              borderSide: BorderSide.none,
                            ),
                          ),
                        ),
                      ),
                      const SizedBox(width: 6),
                      ValueListenableBuilder(
                        valueListenable: _max,
                        builder: (context, v, _) => Text(
                          '/ ${exam == null ? v.text : _fmt(exam.maxMark)}',
                          style: TextStyle(fontSize: 14, color: TeacherColors.muted(context)),
                        ),
                      ),
                    ],
                  ),
                ),
            ],
          ),
        ],
      ),
    );
  }
}
