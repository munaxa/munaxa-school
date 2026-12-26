import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../core/theme/tokens.dart';
import '../../data/student/student_api.dart';
import '../../l10n/formats.dart';
import '../../l10n/strings.dart';
import 'student_providers.dart';
import 'student_ui.dart';

/// Study materials from the teachers, grouped by subject. Each opens outside the app: a link or
/// video in its app, a file or document as a download.
class StudentResourcesTab extends ConsumerWidget {
  const StudentResourcesTab({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(stringsProvider);
    final f = ref.watch(formatsProvider);
    final async = ref.watch(studentResourcesProvider);
    final resources = async.valueOrNull;
    final bottom = MediaQuery.paddingOf(context).bottom;

    final bySubject = <String, List<LearningResource>>{};
    for (final r in resources ?? const <LearningResource>[]) {
      bySubject.putIfAbsent(r.subject ?? s.t('student.study.general'), () => []).add(r);
    }

    return RefreshIndicator.adaptive(
      onRefresh: () async {
        ref.invalidate(studentResourcesProvider);
        await ref.read(studentResourcesProvider.future);
      },
      child: CustomScrollView(
        slivers: [
          SliverSafeArea(
            bottom: false,
            sliver: SliverToBoxAdapter(
              child: StudentPageHeader(
                title: s.t('student.tab.study'),
                eyebrow: resources == null || resources.isEmpty
                    ? null
                    : s.f('student.study.count', {'n': f.number(resources.length)}),
              ),
            ),
          ),
          if (async.isLoading && resources == null)
            const SliverToBoxAdapter(child: SizedBox(height: 240))
          else if (async.hasError && resources == null)
            SliverToBoxAdapter(
              child: Padding(
                padding: const EdgeInsets.only(top: AppSpace.lg),
                child: StudentQuiet(
                  text: s.t('student.loadFailed'),
                  action: s.t('common.retry'),
                  onAction: () => ref.invalidate(studentResourcesProvider),
                ),
              ),
            )
          else if (bySubject.isEmpty)
            SliverToBoxAdapter(
              child: Padding(
                padding: const EdgeInsets.only(top: AppSpace.lg),
                child: StudentQuiet(text: s.t('empty.noResources')),
              ),
            )
          else
            for (final entry in bySubject.entries) ...[
              SliverToBoxAdapter(child: StudentSectionTitle(title: entry.key)),
              SliverToBoxAdapter(
                child: StudentPanelRows(
                  indent: 70,
                  children: [for (final r in entry.value) _ResourceRow(resource: r)],
                ),
              ),
            ],
          SliverPadding(padding: EdgeInsets.only(bottom: bottom + AppSpace.xxl)),
        ],
      ),
    );
  }
}

class _ResourceRow extends ConsumerWidget {
  const _ResourceRow({required this.resource});

  final LearningResource resource;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(stringsProvider);
    final theme = Theme.of(context);
    final colors = theme.colorScheme;
    final (icon, kind) = switch (resource.type) {
      'VIDEO' => (Icons.play_arrow_rounded, s.t('student.study.video')),
      'LINK' => (Icons.link_rounded, s.t('student.study.link')),
      'DOCUMENT' => (Icons.article_outlined, s.t('student.study.document')),
      _ => (Icons.insert_drive_file_outlined, s.t('student.study.file')),
    };
    final url = resource.openUrl;
    final description = resource.description;
    return ListTile(
      contentPadding: const EdgeInsets.symmetric(horizontal: AppSpace.lg, vertical: AppSpace.xs),
      leading: Container(
        width: 42,
        height: 42,
        decoration: BoxDecoration(
          color: colors.primaryContainer,
          borderRadius: BorderRadius.circular(AppRadius.md),
        ),
        child: Icon(icon, color: colors.onPrimaryContainer),
      ),
      title: Text(
        resource.title,
        maxLines: 2,
        overflow: TextOverflow.ellipsis,
        style: theme.textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w600),
      ),
      subtitle: Text(
        description == null || description.isEmpty ? kind : '$kind · $description',
        maxLines: 1,
        overflow: TextOverflow.ellipsis,
      ),
      trailing: url == null
          ? null
          : Icon(Icons.open_in_new, size: 20, color: colors.onSurfaceVariant, semanticLabel: s.t('student.study.open')),
      onTap: url == null
          ? null
          : () async {
              final messenger = ScaffoldMessenger.of(context);
              final ok = await launchUrl(Uri.parse(url), mode: LaunchMode.externalApplication);
              if (!ok) {
                messenger.showSnackBar(SnackBar(content: Text(s.t('resources.openFailed'))));
              }
            },
    );
  }
}
