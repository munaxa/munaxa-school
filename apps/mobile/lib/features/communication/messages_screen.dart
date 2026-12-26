import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:intl/intl.dart';

import '../../data/communication/notifications_api.dart';
import '../../l10n/strings.dart';
import '../shell/dashboard_widgets.dart';
import 'notifications_providers.dart';

/// The bell in the app bar of the Parent and Student apps: shows how many messages are unread and
/// opens [MessagesScreen].
class MessagesBellButton extends ConsumerWidget {
  const MessagesBellButton({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(stringsProvider);
    final unread = ref.watch(unreadCountProvider).valueOrNull ?? 0;
    return IconButton(
      tooltip: s.t('messages.title'),
      onPressed: () => Navigator.of(
        context,
      ).push(MaterialPageRoute<void>(builder: (_) => const MessagesScreen())),
      icon: Badge(
        isLabelVisible: unread > 0,
        label: Text(unread > 99 ? '99+' : '$unread'),
        child: Icon(unread > 0 ? Icons.notifications : Icons.notifications_none),
      ),
    );
  }
}

/// Everything the school sent this person: announcements from the office, class messages from
/// teachers and notices about their children. Newest first; an unread one has a dot until opened.
class MessagesScreen extends ConsumerWidget {
  const MessagesScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(stringsProvider);
    final unread = ref.watch(unreadCountProvider).valueOrNull ?? 0;
    final canPop = Navigator.of(context).canPop();
    return Scaffold(
      appBar: AppBar(
        title: Text(s.t('messages.title')),
        // Opened from a phone notification there is nothing under it: go to the app's home.
        leading: canPop ? null : const _HomeButton(),
        actions: [
          if (unread > 0)
            TextButton(
              onPressed: () async {
                await ref.read(notificationsApiProvider).markAllRead();
                refreshMessages(ref);
              },
              child: Text(s.t('messages.markAllRead')),
            ),
        ],
      ),
      body: const MessageList(),
    );
  }
}

class _HomeButton extends StatelessWidget {
  const _HomeButton();

  @override
  Widget build(BuildContext context) {
    return IconButton(
      icon: const BackButtonIcon(),
      tooltip: MaterialLocalizations.of(context).backButtonTooltip,
      onPressed: () => GoRouter.of(context).go('/'),
    );
  }
}

/// The list itself, also used for the Teacher app's inbox.
class MessageList extends ConsumerWidget {
  const MessageList({super.key, this.header});

  /// Shown above the messages (the Teacher inbox puts its unread card there).
  final Widget? header;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(stringsProvider);
    final feed = ref.watch(myNotificationsProvider);
    return RefreshIndicator(
      onRefresh: () async {
        refreshMessages(ref);
        await ref.read(myNotificationsProvider.future).catchError((_) => <AppNotification>[]);
      },
      child: ListView(
        physics: const AlwaysScrollableScrollPhysics(),
        padding: const EdgeInsets.fromLTRB(16, 12, 16, 96),
        children: [
          if (header != null) ...[header!, const SizedBox(height: 8)],
          feed.when(
            loading: () => const AsyncSection(loading: true, error: null, child: SizedBox()),
            error: (e, _) => AsyncSection(
              loading: false,
              error: e,
              onRetry: () => refreshMessages(ref),
              child: const SizedBox(),
            ),
            data: (items) {
              if (items.isEmpty) {
                return Padding(
                  padding: const EdgeInsets.symmetric(vertical: 48),
                  child: Column(
                    children: [
                      Icon(
                        Icons.mark_email_read_outlined,
                        size: 48,
                        color: Theme.of(context).colorScheme.onSurfaceVariant,
                      ),
                      const SizedBox(height: 12),
                      Text(s.t('messages.empty'), textAlign: TextAlign.center),
                    ],
                  ),
                );
              }
              return Column(children: [for (final n in items) _MessageTile(message: n)]);
            },
          ),
        ],
      ),
    );
  }
}

class _MessageTile extends ConsumerWidget {
  const _MessageTile({required this.message});

  final AppNotification message;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(stringsProvider);
    final scheme = Theme.of(context).colorScheme;
    final unread = !message.read;
    return Card(
      child: ListTile(
        onTap: () => openMessage(context, ref, message),
        leading: CircleAvatar(
          backgroundColor: unread ? scheme.primaryContainer : scheme.surfaceContainerHighest,
          foregroundColor: unread ? scheme.onPrimaryContainer : scheme.onSurfaceVariant,
          child: Icon(message.isAnnouncement ? Icons.campaign_outlined : Icons.notifications_none),
        ),
        title: Text(
          message.titleFor(s.lang),
          maxLines: 1,
          overflow: TextOverflow.ellipsis,
          style: TextStyle(fontWeight: unread ? FontWeight.w700 : FontWeight.w500),
        ),
        subtitle: Text(message.bodyFor(s.lang), maxLines: 2, overflow: TextOverflow.ellipsis),
        trailing: Column(
          mainAxisAlignment: MainAxisAlignment.center,
          crossAxisAlignment: CrossAxisAlignment.end,
          children: [
            if (message.createdAt != null)
              Text(
                shortWhen(message.createdAt!, s.lang),
                style: Theme.of(context).textTheme.labelSmall,
              ),
            if (unread) ...[
              const SizedBox(height: 6),
              Semantics(
                label: s.t('messages.unread'),
                child: Container(
                  width: 10,
                  height: 10,
                  decoration: BoxDecoration(color: scheme.primary, shape: BoxShape.circle),
                ),
              ),
            ],
          ],
        ),
      ),
    );
  }
}

/// Open one message: mark it read (best effort) and show all of it.
Future<void> openMessage(BuildContext context, WidgetRef ref, AppNotification message) async {
  if (!message.read) {
    ref
        .read(notificationsApiProvider)
        .markRead(message.id)
        .then((_) => refreshMessages(ref), onError: (_) {});
  }
  await Navigator.of(context).push(
    MaterialPageRoute<void>(builder: (_) => MessageDetailScreen(message: message.markedRead())),
  );
}

/// One message, in full.
class MessageDetailScreen extends ConsumerWidget {
  const MessageDetailScreen({super.key, required this.message});

  final AppNotification message;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(stringsProvider);
    final text = Theme.of(context).textTheme;
    return Scaffold(
      appBar: AppBar(
        title: Text(s.t(message.isAnnouncement ? 'messages.announcement' : 'messages.notice')),
      ),
      body: SelectionArea(
        child: ListView(
          padding: const EdgeInsets.fromLTRB(20, 16, 20, 40),
          children: [
            Text(message.titleFor(s.lang), style: text.headlineSmall),
            if (message.createdAt != null) ...[
              const SizedBox(height: 6),
              Text(
                longWhen(message.createdAt!, s.lang),
                style: text.bodySmall?.copyWith(
                  color: Theme.of(context).colorScheme.onSurfaceVariant,
                ),
              ),
            ],
            const SizedBox(height: 20),
            Text(message.bodyFor(s.lang), style: text.bodyLarge?.copyWith(height: 1.5)),
          ],
        ),
      ),
    );
  }
}

/// "10:30" today, "Mon" this week, else "3 Dec", in the app's language.
String shortWhen(DateTime at, String lang, {DateTime? now}) {
  final today = now ?? DateTime.now();
  final sameDay = at.year == today.year && at.month == today.month && at.day == today.day;
  if (sameDay) return DateFormat.Hm(lang).format(at);
  if (today.difference(at).inDays < 6 && !at.isAfter(today)) {
    return DateFormat.E(lang).format(at);
  }
  if (at.year == today.year) return DateFormat.MMMd(lang).format(at);
  return DateFormat.yMMMd(lang).format(at);
}

/// "26 Dec 2026, 10:30".
String longWhen(DateTime at, String lang) =>
    '${DateFormat.yMMMd(lang).format(at)}, ${DateFormat.Hm(lang).format(at)}';
