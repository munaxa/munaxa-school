import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../data/teacher/teacher_api.dart';
import '../../l10n/strings.dart';
import 'teacher_providers.dart';

/// Write a message to one of the teacher's classes. The class's students and their parents get
/// it in their app. Only the teacher's own classes are offered (and accepted by the server).
class TeacherMessageCompose extends ConsumerStatefulWidget {
  const TeacherMessageCompose({super.key, this.initialClass});

  final TeacherClass? initialClass;

  @override
  ConsumerState<TeacherMessageCompose> createState() => _TeacherMessageComposeState();
}

class _TeacherMessageComposeState extends ConsumerState<TeacherMessageCompose> {
  late String? _sectionId = widget.initialClass?.sectionId;
  final _title = TextEditingController();
  final _body = TextEditingController();
  bool _sending = false;

  @override
  void dispose() {
    _title.dispose();
    _body.dispose();
    super.dispose();
  }

  Future<void> _send() async {
    final s = ref.read(stringsProvider);
    final messenger = ScaffoldMessenger.of(context);
    final sectionId = _sectionId;
    if (sectionId == null || _title.text.trim().isEmpty || _body.text.trim().isEmpty) {
      messenger.showSnackBar(SnackBar(content: Text(s.t('teacher.fillMessage'))));
      return;
    }
    setState(() => _sending = true);
    final navigator = Navigator.of(context);
    try {
      final recipients = await ref
          .read(teacherApiProvider)
          .sendMessage(sectionId: sectionId, title: _title.text.trim(), body: _body.text.trim());
      ref.invalidate(sentMessagesProvider);
      messenger.showSnackBar(
        SnackBar(content: Text('${s.t('teacher.messageSent')} ($recipients)')),
      );
      navigator.pop();
    } catch (_) {
      messenger.showSnackBar(SnackBar(content: Text(s.t('teacher.sendFailed'))));
      if (mounted) setState(() => _sending = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final s = ref.watch(stringsProvider);
    final classes = ref.watch(myClassesProvider).valueOrNull ?? const <TeacherClass>[];

    return Scaffold(
      appBar: AppBar(title: Text(s.t('teacher.messageClass'))),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          DropdownButtonFormField<String>(
            initialValue: _sectionId,
            decoration: InputDecoration(
              labelText: s.t('teacher.toClass'),
              border: const OutlineInputBorder(),
            ),
            items: [
              for (final c in classes)
                DropdownMenuItem(value: c.sectionId, child: Text(c.label(s.lang))),
            ],
            onChanged: (v) => setState(() => _sectionId = v),
          ),
          const SizedBox(height: 8),
          Text(s.t('teacher.messageAudience'), style: Theme.of(context).textTheme.bodySmall),
          const SizedBox(height: 12),
          TextField(
            controller: _title,
            maxLength: 200,
            decoration: InputDecoration(
              labelText: s.t('teacher.messageTitle'),
              border: const OutlineInputBorder(),
            ),
          ),
          TextField(
            controller: _body,
            maxLength: 4000,
            maxLines: 6,
            decoration: InputDecoration(
              labelText: s.t('teacher.messageBody'),
              border: const OutlineInputBorder(),
            ),
          ),
        ],
      ),
      bottomNavigationBar: SafeArea(
        child: Padding(
          padding: const EdgeInsets.all(12),
          child: FilledButton.icon(
            onPressed: _sending ? null : _send,
            icon: const Icon(Icons.send),
            label: Text(_sending ? s.t('teacher.sending') : s.t('teacher.send')),
          ),
        ),
      ),
    );
  }
}
