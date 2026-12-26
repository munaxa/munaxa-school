import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../data/communication/notifications_api.dart';
import '../../data/teacher/teacher_api.dart';
import '../../l10n/strings.dart';
import '../communication/messages_screen.dart';
import '../communication/notifications_providers.dart';
import 'teacher_message_compose.dart';
import 'teacher_providers.dart';
import 'teacher_ui.dart';

/// Messages, as folder tabs: Inbox (what the school sent this teacher) and Sent (what the teacher
/// sent to their classes), with a teal card to write to a class.
class TeacherMessagesTab extends ConsumerStatefulWidget {
  const TeacherMessagesTab({super.key});

  @override
  ConsumerState<TeacherMessagesTab> createState() => _TeacherMessagesTabState();
}

class _TeacherMessagesTabState extends ConsumerState<TeacherMessagesTab> {
  int _tab = 0;

  @override
  Widget build(BuildContext context) {
    final s = ref.watch(stringsProvider);
    final unread = ref.watch(unreadCountProvider).valueOrNull ?? 0;
    final classes = ref.watch(myClassesProvider).valueOrNull ?? const <TeacherClass>[];

    final body = <Widget>[
      FolderTabs(
        labels: [s.t('teacher.inbox'), s.t('teacher.sent')],
        index: _tab,
        onSelected: (i) => setState(() => _tab = i),
      ),
      const SizedBox(height: 14),
    ];

    if (_tab == 0) {
      final feed = ref.watch(myNotificationsProvider);
      body.addAll(
        feed.when(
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
              onRetry: () => refreshMessages(ref),
            ),
          ],
          data: (items) => items.isEmpty
              ? [PanelNote(s.t('messages.empty'))]
              : [
                  PanelGroup(indent: 60, children: [for (final n in items) _InboxRow(message: n)]),
                ],
        ),
      );
    } else {
      final sent = ref.watch(sentMessagesProvider);
      body.add(
        LeadCard(
          label: s.t('teacher.writeToClass'),
          line: s.t('teacher.studentsAndParentsGetIt'),
          buttonLabel: s.t('teacher.new'),
          buttonIcon: Icons.add,
          onButton: () => Navigator.of(context)
              .push(MaterialPageRoute<void>(builder: (_) => const TeacherMessageCompose()))
              .then((_) => ref.invalidate(sentMessagesProvider)),
        ),
      );
      body.add(PanelSection(s.t('teacher.sent')));
      body.addAll(
        sent.when(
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
              onRetry: () => ref.invalidate(sentMessagesProvider),
            ),
          ],
          data: (items) => items.isEmpty
              ? [PanelNote(s.t('teacher.noSent'))]
              : [
                  PanelGroup(
                    indent: 66,
                    children: [
                      for (final m in items)
                        Builder(
                          builder: (context) {
                            final c = classes.where((c) => c.sectionId == m.sectionId).firstOrNull;
                            final at = DateTime.tryParse(m.createdAt);
                            return PanelRow(
                              leading: ClassBadge(
                                code: c == null ? '·' : classCode(c),
                                color:
                                    TeacherColors.badges[classColorIndex(
                                          classes,
                                          m.sectionId ?? '',
                                        ) %
                                        TeacherColors.badges.length],
                              ),
                              title: m.title,
                              subtitle: m.body,
                              trailing: at == null
                                  ? null
                                  : Text(
                                      shortWhen(at.toLocal(), s.lang),
                                      style: TextStyle(
                                        fontSize: 14,
                                        color: TeacherColors.muted(context),
                                      ),
                                    ),
                            );
                          },
                        ),
                    ],
                  ),
                ],
        ),
      );
    }

    return SlidingPanelPage(
      onRefresh: () async {
        refreshMessages(ref);
        ref.invalidate(sentMessagesProvider);
      },
      header: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          TopBar(start: TopEyebrow(s.t('teacher.toClassesAndParents'))),
          TopTitle(s.t('teacher.tab.messages')),
          if (unread > 0) TopChip(s.f('teacher.newFromSchool', {'n': '$unread'})),
        ],
      ),
      children: body,
    );
  }
}

class _InboxRow extends ConsumerWidget {
  const _InboxRow({required this.message});

  final AppNotification message;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(stringsProvider);
    final unread = !message.read;
    return PanelRow(
      onTap: () => openMessage(context, ref, message),
      leading: Container(
        width: 32,
        height: 32,
        decoration: BoxDecoration(
          color: unread ? TeacherColors.tint(context) : TeacherColors.fill(context),
          shape: BoxShape.circle,
        ),
        child: Icon(
          message.isAnnouncement ? Icons.campaign_outlined : Icons.notifications_none,
          size: 18,
          color: unread ? Colors.white : TeacherColors.muted(context),
        ),
      ),
      title: message.titleFor(s.lang),
      titleStyle: TextStyle(fontSize: 17, fontWeight: unread ? FontWeight.w700 : FontWeight.w500),
      subtitle: message.bodyFor(s.lang),
      trailing: Column(
        crossAxisAlignment: CrossAxisAlignment.end,
        children: [
          if (message.createdAt != null)
            Text(
              shortWhen(message.createdAt!, s.lang),
              style: TextStyle(fontSize: 13, color: TeacherColors.muted(context)),
            ),
          if (unread) ...[
            const SizedBox(height: 6),
            Semantics(
              label: s.t('messages.unread'),
              child: Container(
                width: 10,
                height: 10,
                decoration: BoxDecoration(
                  color: TeacherColors.tint(context),
                  shape: BoxShape.circle,
                ),
              ),
            ),
          ],
        ],
      ),
    );
  }
}
