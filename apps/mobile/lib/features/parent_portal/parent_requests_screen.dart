import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/theme/tokens.dart';
import '../../data/parent_portal/parent_portal_api.dart';
import '../../l10n/formats.dart';
import '../../l10n/strings.dart';
import '../student/student_ui.dart';
import 'parent_documents_screen.dart';
import 'parent_meetings_screen.dart';
import 'parent_portal_providers.dart';
import 'parent_ui.dart';

/// Opens the form for a new leave or absence request for the selected child.
Future<void> showNewLeaveSheet(BuildContext context) => showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      builder: (_) => const _NewRequestSheet(),
    );

/// Asks before a step that cannot be undone (owner rule: every Delete or Cancel confirms).
Future<bool> confirmParentStep(
  BuildContext context,
  AppStrings s, {
  required String title,
  required String action,
}) async {
  final ok = await showDialog<bool>(
    context: context,
    builder: (c) => AlertDialog(
      title: Text(title),
      actions: [
        TextButton(onPressed: () => Navigator.of(c).pop(false), child: Text(s.t('parent.keep'))),
        TextButton(
          onPressed: () => Navigator.of(c).pop(true),
          style: TextButton.styleFrom(foregroundColor: Theme.of(c).colorScheme.error),
          child: Text(action),
        ),
      ],
    ),
  );
  return ok ?? false;
}

/// Requests (owner, 26 Dec 2026): folder tabs for Leave, Meetings and Documents.
class ParentRequestsTab extends ConsumerWidget {
  const ParentRequestsTab({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(stringsProvider);
    final f = ref.watch(formatsProvider);
    final folder = ref.watch(parentRequestsFolderProvider);
    final requests = ref.watch(leaveRequestsProvider).valueOrNull;
    final waiting = (requests ?? const []).where((r) => r.status == 'PENDING').length;
    return ParentTealPage(
      title: s.t('parent.tab.requests'),
      chip: requests == null
          ? null
          : StudentStatusChip(
              text: waiting == 0
                  ? s.t('parent.requests.noneWaiting')
                  : s.f('parent.requests.waitingN', {'n': f.number(waiting)}),
            ),
      onRefresh: () async {
        ref.invalidate(leaveRequestsProvider);
        ref.invalidate(openPtmSlotsProvider);
        ref.invalidate(ptmBookingsProvider);
        ref.invalidate(childDocumentsProvider);
      },
      slivers: [
        SliverToBoxAdapter(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              const SizedBox(height: AppSpace.md),
              ParentFolderTabs(
                labels: [
                  s.t('requests.leave'),
                  s.t('parent.tab.meetings'),
                  s.t('parent.tab.documents'),
                ],
                index: folder,
                onSelect: (i) => ref.read(parentRequestsFolderProvider.notifier).state = i,
              ),
              const SizedBox(height: AppSpace.lg),
              switch (folder) {
                1 => const ParentMeetingsFolder(),
                2 => const ParentDocumentsFolder(),
                _ => const _LeaveFolder(),
              },
            ],
          ),
        ),
      ],
    );
  }
}

class _LeaveFolder extends ConsumerWidget {
  const _LeaveFolder();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(stringsProvider);
    final f = ref.watch(formatsProvider);
    final async = ref.watch(leaveRequestsProvider);
    final children = ref.watch(childrenProvider).valueOrNull ?? const [];
    return async.when(
      loading: () => const Padding(
        padding: EdgeInsets.all(AppSpace.xl),
        child: Center(child: CircularProgressIndicator()),
      ),
      error: (e, _) => StudentQuiet(
        text: s.t('common.loadError'),
        action: s.t('common.retry'),
        onAction: () => ref.invalidate(leaveRequestsProvider),
      ),
      data: (requests) {
        final waiting = requests.where((r) => r.status == 'PENDING').toList();
        final next = waiting.isEmpty ? null : waiting.first;
        return Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            ParentLeadCard(
              label: s.t('parent.requests.waiting'),
              value: f.number(waiting.length),
              note: next == null ? s.t('parent.requests.nothingWaiting') : _dates(f, next),
              action: s.t('parent.new'),
              actionIcon: Icons.add_rounded,
              onAction: () => showNewLeaveSheet(context),
            ),
            StudentSectionTitle(title: s.t('parent.requests.all')),
            if (requests.isEmpty)
              StudentQuiet(text: s.t('empty.noRequests'))
            else
              StudentPanelRows(
                children: [
                  for (final r in requests)
                    _RequestRow(
                      request: r,
                      childName: children.length > 1
                          ? children
                                .where((c) => c.studentId == r.studentId)
                                .map((c) => s.lang == 'ar' ? c.firstNameAr : c.firstNameEn)
                                .firstOrNull
                          : null,
                    ),
                ],
              ),
          ],
        );
      },
    );
  }
}

String _dates(AppFormats f, LeaveRequest r) {
  final a = f.isoDate(r.startDate);
  final b = f.isoDate(r.endDate);
  return a == b ? a : '$a – $b';
}

class _RequestRow extends ConsumerWidget {
  const _RequestRow({required this.request, this.childName});

  final LeaveRequest request;
  final String? childName;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(stringsProvider);
    final f = ref.watch(formatsProvider);
    final (word, tone) = switch (request.status) {
      'APPROVED' => (s.t('parent.status.approved'), StatusTone.done),
      'REJECTED' => (s.t('parent.status.rejected'), StatusTone.quiet),
      'CANCELLED' => (s.t('parent.status.cancelled'), StatusTone.quiet),
      _ => (s.t('parent.status.waiting'), StatusTone.waiting),
    };
    return ParentRow(
      icon: Icons.event_outlined,
      title: _dates(f, request),
      subtitle: [
        if (childName != null) childName!,
        request.type == 'ABSENCE' ? s.t('requests.absence') : s.t('requests.leave'),
        if (request.reason.isNotEmpty) request.reason,
      ].join(' · '),
      trailing: ParentStatusWord(text: word, tone: tone),
      chevron: false,
      onTap: request.status != 'PENDING'
          ? null
          : () async {
              final ok = await confirmParentStep(
                context,
                s,
                title: s.t('parent.requests.cancelAsk'),
                action: s.t('parent.requests.cancel'),
              );
              if (!ok) return;
              await ref.read(parentPortalApiProvider).cancelLeaveRequest(request.id);
              ref.invalidate(leaveRequestsProvider);
              ref.invalidate(childDashboardProvider);
            },
    );
  }
}

class _NewRequestSheet extends ConsumerStatefulWidget {
  const _NewRequestSheet();

  @override
  ConsumerState<_NewRequestSheet> createState() => _NewRequestSheetState();
}

class _NewRequestSheetState extends ConsumerState<_NewRequestSheet> {
  final _reason = TextEditingController();
  String _type = 'LEAVE';
  DateTime? _start;
  DateTime? _end;
  bool _saving = false;
  String? _error;

  @override
  void dispose() {
    _reason.dispose();
    super.dispose();
  }

  String _fmt(DateTime d) => d.toIso8601String().substring(0, 10);

  Future<void> _pickDate({required bool isStart}) async {
    final now = DateTime.now();
    final picked = await showDatePicker(
      context: context,
      initialDate: isStart ? (_start ?? now) : (_end ?? _start ?? now),
      firstDate: now.subtract(const Duration(days: 30)),
      lastDate: now.add(const Duration(days: 365)),
    );
    if (picked != null) {
      setState(() {
        if (isStart) {
          _start = picked;
          if (_end != null && _end!.isBefore(picked)) _end = picked;
        } else {
          _end = picked;
        }
      });
    }
  }

  Future<void> _submit() async {
    final strings = ref.read(stringsProvider);
    final childId = ref.read(selectedChildIdProvider);
    if (childId == null) {
      setState(() => _error = strings.t('requests.selectChildFirst'));
      return;
    }
    if (_start == null || _end == null || _reason.text.trim().isEmpty) {
      setState(() => _error = strings.t('requests.pickDatesReason'));
      return;
    }
    setState(() {
      _saving = true;
      _error = null;
    });
    try {
      await ref.read(parentPortalApiProvider).submitLeaveRequest(
            studentId: childId,
            type: _type,
            startDate: _fmt(_start!),
            endDate: _fmt(_end!),
            reason: _reason.text.trim(),
          );
      ref.invalidate(leaveRequestsProvider);
      ref.invalidate(childDashboardProvider);
      if (mounted) Navigator.of(context).pop();
    } catch (_) {
      setState(() => _error = strings.t('requests.submitFailed'));
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final s = ref.watch(stringsProvider);
    final f = ref.watch(formatsProvider);
    final bottomInset = MediaQuery.of(context).viewInsets.bottom;
    return Padding(
      padding: EdgeInsets.fromLTRB(16, 16, 16, 16 + bottomInset),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(s.t('requests.new'), style: Theme.of(context).textTheme.titleLarge),
          const SizedBox(height: 16),
          SegmentedButton<String>(
            segments: [
              ButtonSegment(value: 'LEAVE', label: Text(s.t('requests.leave'))),
              ButtonSegment(value: 'ABSENCE', label: Text(s.t('requests.absence'))),
            ],
            selected: {_type},
            onSelectionChanged: (sel) => setState(() => _type = sel.first),
          ),
          const SizedBox(height: 12),
          Row(
            children: [
              Expanded(
                child: OutlinedButton(
                  onPressed: () => _pickDate(isStart: true),
                  child: Text(_start == null ? s.t('requests.startDate') : f.date(_start!)),
                ),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: OutlinedButton(
                  onPressed: () => _pickDate(isStart: false),
                  child: Text(_end == null ? s.t('requests.endDate') : f.date(_end!)),
                ),
              ),
            ],
          ),
          const SizedBox(height: 12),
          TextField(
            controller: _reason,
            decoration:
                InputDecoration(labelText: s.t('requests.reason'), border: const OutlineInputBorder()),
            maxLines: 3,
          ),
          if (_error != null) ...[
            const SizedBox(height: 12),
            Text(_error!, style: TextStyle(color: Theme.of(context).colorScheme.error)),
          ],
          const SizedBox(height: 16),
          FilledButton(
            onPressed: _saving ? null : _submit,
            child: Text(_saving ? s.t('requests.submitting') : s.t('requests.submit')),
          ),
        ],
      ),
    );
  }
}
