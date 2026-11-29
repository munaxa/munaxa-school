import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../data/teacher/teacher_api.dart';
import '../../l10n/formats.dart';
import '../../l10n/strings.dart';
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
    final feed = ref.watch(myNotificationsProvider);
    final s = ref.watch(stringsProvider);

    return RefreshIndicator(
      onRefresh: () async {
        ref.invalidate(unreadCountProvider);
        ref.invalidate(myNotificationsProvider);
      },
      child: ListView(
        padding: const EdgeInsets.fromLTRB(16, 16, 16, 96),
        children: [
          MetricCard(
            label: s.t('metric.unreadNotifications'),
            value: unread.maybeWhen(data: (n) => '$n', orElse: () => '—'),
            icon: Icons.notifications,
          ),
          const SizedBox(height: 8),
          feed.when(
            loading: () => const AsyncSection(loading: true, error: null, child: SizedBox()),
            error: (e, _) => AsyncSection(
              loading: false,
              error: e,
              onRetry: () => ref.invalidate(myNotificationsProvider),
              child: const SizedBox(),
            ),
            data: (items) {
              if (items.isEmpty) {
                return Padding(
                  padding: const EdgeInsets.all(16),
                  child: Text(s.t('empty.noNotifications')),
                );
              }
              return Column(
                children: [
                  for (final n in items)
                    Card(
                      child: ListTile(
                        leading: Icon(
                          n.read ? Icons.mark_email_read : Icons.mark_email_unread,
                          color: n.read
                              ? Theme.of(context).colorScheme.onSurfaceVariant
                              : Theme.of(context).colorScheme.primary,
                        ),
                        title: Text(n.title),
                        subtitle: Text(n.body, maxLines: 2, overflow: TextOverflow.ellipsis),
                      ),
                    ),
                ],
              );
            },
          ),
        ],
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
