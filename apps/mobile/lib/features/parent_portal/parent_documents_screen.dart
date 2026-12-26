import 'dart:typed_data';

import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../l10n/strings.dart';
import '../../core/theme/tokens.dart';
import '../../l10n/formats.dart';
import '../student/student_ui.dart';
import 'parent_ui.dart';
import 'parent_portal_providers.dart';

const _categories = ['REPORT_CARD', 'MEDICAL', 'ID', 'CERTIFICATE', 'OTHER'];

String _contentTypeFor(String? ext) {
  switch ((ext ?? '').toLowerCase()) {
    case 'pdf':
      return 'application/pdf';
    case 'png':
      return 'image/png';
    case 'jpg':
    case 'jpeg':
      return 'image/jpeg';
    case 'doc':
      return 'application/msword';
    case 'docx':
      return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    default:
      return 'application/octet-stream';
  }
}

const _categoryKeys = {
  'REPORT_CARD': 'parent.docs.reportCard',
  'MEDICAL': 'parent.docs.medical',
  'ID': 'parent.docs.id',
  'CERTIFICATE': 'parent.docs.certificate',
  'OTHER': 'parent.docs.other',
};

String _categoryName(AppStrings s, String c) => s.t(_categoryKeys[c] ?? 'parent.docs.other');

/// Picks a file on the phone and opens the upload form for the selected child.
Future<void> pickAndUploadDocument(BuildContext context, WidgetRef ref, String childId) async {
  final result = await FilePicker.platform.pickFiles(withData: true);
  final file = result?.files.single;
  final bytes = file?.bytes;
  if (file == null || bytes == null) return;
  if (!context.mounted) return;
  await showModalBottomSheet<void>(
    context: context,
    isScrollControlled: true,
    showDragHandle: true,
    builder: (_) => _UploadSheet(
      studentId: childId,
      fileName: file.name,
      contentType: _contentTypeFor(file.extension),
      bytes: bytes,
    ),
  );
}

/// The Documents folder of Requests: the selected child's documents, and Add.
class ParentDocumentsFolder extends ConsumerWidget {
  const ParentDocumentsFolder({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final docsAsync = ref.watch(childDocumentsProvider);
    final childId = ref.watch(selectedChildIdProvider);
    final s = ref.watch(stringsProvider);
    final f = ref.watch(formatsProvider);
    final count = docsAsync.valueOrNull?.length ?? 0;

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        ParentLeadCard(
          label: s.t('parent.docs.folder'),
          value: f.number(count),
          note: s.t('parent.docs.hint'),
          action: s.t('parent.add'),
          actionIcon: Icons.add_rounded,
          onAction: childId == null ? null : () => pickAndUploadDocument(context, ref, childId),
        ),
        StudentSectionTitle(title: s.t('parent.tab.documents')),
        docsAsync.when(
          loading: () => const Center(child: CircularProgressIndicator()),
          error: (e, _) => StudentQuiet(
            text: s.t('common.loadError'),
            action: s.t('common.retry'),
            onAction: () => ref.invalidate(childDocumentsProvider),
          ),
          data: (docs) => docs.isEmpty
              ? StudentQuiet(text: s.t('empty.noDocuments'))
              : StudentPanelRows(
                  children: [
                    for (final d in docs)
                      ParentRow(
                        icon: Icons.description_outlined,
                        title: d.title,
                        subtitle: '${_categoryName(s, d.category)} · ${d.fileName}',
                        onTap: d.downloadUrl.isEmpty
                            ? null
                            : () async {
                                final messenger = ScaffoldMessenger.of(context);
                                final ok = await launchUrl(
                                  Uri.parse(d.downloadUrl),
                                  mode: LaunchMode.externalApplication,
                                );
                                if (!ok) {
                                  messenger.showSnackBar(
                                    SnackBar(content: Text(s.t('documents.openFailed'))),
                                  );
                                }
                              },
                      ),
                  ],
                ),
        ),
        const SizedBox(height: AppSpace.sm),
      ],
    );
  }
}

class _UploadSheet extends ConsumerStatefulWidget {
  const _UploadSheet({
    required this.studentId,
    required this.fileName,
    required this.contentType,
    required this.bytes,
  });

  final String studentId;
  final String fileName;
  final String contentType;
  final Uint8List bytes;

  @override
  ConsumerState<_UploadSheet> createState() => _UploadSheetState();
}

class _UploadSheetState extends ConsumerState<_UploadSheet> {
  late final TextEditingController _title =
      TextEditingController(text: _stripExtension(widget.fileName));
  String _category = _categories.first;
  bool _saving = false;
  String? _error;

  static String _stripExtension(String name) {
    final dot = name.lastIndexOf('.');
    return dot > 0 ? name.substring(0, dot) : name;
  }

  @override
  void dispose() {
    _title.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    final strings = ref.read(stringsProvider);
    if (_title.text.trim().isEmpty) {
      setState(() => _error = strings.t('documents.addTitle'));
      return;
    }
    setState(() {
      _saving = true;
      _error = null;
    });
    try {
      await ref.read(parentPortalApiProvider).uploadDocument(
            studentId: widget.studentId,
            title: _title.text.trim(),
            category: _category,
            fileName: widget.fileName,
            contentType: widget.contentType,
            bytes: widget.bytes,
          );
      ref.invalidate(childDocumentsProvider);
      ref.invalidate(childDashboardProvider);
      if (mounted) Navigator.of(context).pop();
    } catch (_) {
      setState(() => _error = strings.t('documents.uploadFailed'));
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final s = ref.watch(stringsProvider);
    final bottomInset = MediaQuery.of(context).viewInsets.bottom;
    return Padding(
      padding: EdgeInsets.fromLTRB(16, 16, 16, 16 + bottomInset),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(s.t('documents.uploadTitle'), style: Theme.of(context).textTheme.titleLarge),
          const SizedBox(height: 4),
          Text(widget.fileName, style: Theme.of(context).textTheme.bodySmall),
          const SizedBox(height: 16),
          TextField(
            controller: _title,
            decoration:
                InputDecoration(labelText: s.t('documents.title'), border: const OutlineInputBorder()),
          ),
          const SizedBox(height: 12),
          DropdownButtonFormField<String>(
            initialValue: _category,
            decoration: InputDecoration(
                labelText: s.t('documents.category'), border: const OutlineInputBorder()),
            items: [
              for (final c in _categories) DropdownMenuItem(value: c, child: Text(_categoryName(s, c))),
            ],
            onChanged: (v) => setState(() => _category = v ?? _categories.first),
          ),
          if (_error != null) ...[
            const SizedBox(height: 12),
            Text(_error!, style: TextStyle(color: Theme.of(context).colorScheme.error)),
          ],
          const SizedBox(height: 16),
          FilledButton(
            onPressed: _saving ? null : _submit,
            child: Text(_saving ? s.t('documents.uploading') : s.t('documents.upload')),
          ),
        ],
      ),
    );
  }
}
