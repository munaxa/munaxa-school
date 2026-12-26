import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/theme/tokens.dart';
import '../../l10n/strings.dart';
import '../academics/class_news_providers.dart';
import '../academics/class_news_view.dart';
import 'student_ui.dart';

/// Study (owner, 26 Dec 2026): schools have no videos or online materials; pupils study from the
/// book, workbook and booklet. So this tab shows what the school sends on WhatsApp today: the next
/// exam with what to study, and what the class studied each day.
class StudentResourcesTab extends ConsumerWidget {
  const StudentResourcesTab({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(stringsProvider);
    final bottom = MediaQuery.paddingOf(context).bottom;
    final days = ref.watch(classDaysProvider).valueOrNull;
    final latest = days == null || days.isEmpty ? null : days.first;
    final className = latest?.sectionName == null
        ? null
        : '${s.lang == 'ar' ? (latest!.gradeNameAr ?? '') : (latest!.gradeNameEn ?? '')} ${latest.sectionName}'
              .trim();
    return RefreshIndicator.adaptive(
      onRefresh: () async {
        ref.invalidate(classDaysProvider);
        ref.invalidate(examSchedulesProvider);
        await ref.read(classDaysProvider.future);
      },
      child: CustomScrollView(
        slivers: [
          SliverSafeArea(
            bottom: false,
            sliver: SliverToBoxAdapter(
              child: StudentPageHeader(
                title: s.t('student.tab.study'),
                eyebrow: className,
              ),
            ),
          ),
          ...classNewsSlivers(
            context,
            ref,
            showAllExams: false,
            onSeeAllExams: () => Navigator.of(context).push(
              MaterialPageRoute<void>(
                builder: (_) => const ClassNewsScreen(examsOnly: true),
              ),
            ),
          ),
          SliverPadding(
            padding: EdgeInsets.only(bottom: bottom + AppSpace.xxl),
          ),
        ],
      ),
    );
  }
}
