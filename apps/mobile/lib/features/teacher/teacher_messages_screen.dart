import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../data/teacher/teacher_api.dart';
import '../../l10n/formats.dart';
import '../../l10n/strings.dart';
import '../communication/messages_screen.dart';
import '../communication/notifications_providers.dart';
import '../shell/dashboard_widgets.dart';
import 'teacher_message_compose.dart';
import 'teacher_providers.dart';

/// Teacher messages: the inbox (the teacher's own notifications) and the messages they sent to
/// their classes, with a button to write a new class message.
class TeacherMessagesTab extends ConsumerWidget {
  const TeacherMessagesTab({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(stringsProvider);
    return DefaultTabController(
      length: 2,
      child: Scaffold(
        floatingActionButton: FloatingActionButton.extended(
          onPressed: () => Navigator.of(
            context,
          ).push(MaterialPageRoute<void>(builder: (_) => const TeacherMessageCompose())),
          icon: const Icon(Icons.edit_outlined),
          label: Text(s.t('teacher.newMessage')),
        ),
        body: Column(
          children: [
            TabBar(
              tabs: [
                Tab(text: s.t('teacher.inbox')),
                Tab(text: s.t('teacher.sent')),
              ],
            ),
            const Expanded(child: TabBarView(children: [_Inbox(), _Sent()])),
          ],
        ),
      ),
    );
  }
}

class _Inbox extends ConsumerWidget {
  const _Inbox();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final unread = ref.watch(unreadCountProvider);
    final s = ref.watch(stringsProvider);
    // The same list as the Parent and Student apps: open a message to read all of it.
    return MessageList(
      header: MetricCard(
        label: s.t('metric.unreadNotifications'),
        value: unread.maybeWhen(data: (n) => '$n', orElse: () => '—'),
        icon: Icons.notifications,
      ),
    );
  }
}

class _Sent extends ConsumerWidget {
  const _Sent();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(stringsProvider);
    final f = ref.watch(formatsProvider);
    final sent = ref.watch(sentMessagesProvider);
    final classes = ref.watch(myClassesProvider).valueOrNull ?? const <TeacherClass>[];
    String classLabel(String? id) =>
        classes.where((c) => c.sectionId == id).map((c) => c.label(s.lang)).firstOrNull ?? '';

    return RefreshIndicator(
      onRefresh: () async => ref.invalidate(sentMessagesProvider),
      child: sent.when(
        loading: () =>
            ListView(children: const [AsyncSection(loading: true, error: null, child: SizedBox())]),
        error: (e, _) => ListView(
          children: [
            AsyncSection(
              loading: false,
              error: e,
              onRetry: () => ref.invalidate(sentMessagesProvider),
              child: const SizedBox(),
            ),
          ],
        ),
        data: (items) => ListView(
          padding: const EdgeInsets.fromLTRB(16, 16, 16, 96),
          children: [
            if (items.isEmpty)
              Padding(padding: const EdgeInsets.all(16), child: Text(s.t('teacher.noSent'))),
            for (final m in items)
              Card(
                child: ListTile(
                  title: Text(m.title),
                  subtitle: Text(
                    '${classLabel(m.sectionId)} · ${f.isoDate(m.createdAt)}\n${m.body}',
                    maxLines: 3,
                    overflow: TextOverflow.ellipsis,
                  ),
                ),
              ),
          ],
        ),
      ),
    );
  }
}
