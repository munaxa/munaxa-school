import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/theme/school_palette.dart';
import '../../l10n/strings.dart';
import '../auth/auth_controller.dart';
import '../auth/staff_sign_in_controller.dart';
import '../settings/app_lock_widgets.dart';
import '../settings/locale_controller.dart';
import '../settings/two_step_screen.dart';
import 'teacher_class_detail_screen.dart';
import 'teacher_providers.dart';
import 'teacher_ui.dart';

/// You: the teacher's name and subjects, their classes, settings (language, fingerprint or face
/// sign-in, two-step sign-in) and Sign out.
class TeacherAccountTab extends ConsumerWidget {
  const TeacherAccountTab({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final auth = ref.watch(authControllerProvider);
    final principal = auth is AuthAuthenticated ? auth.principal : null;
    final s = ref.watch(stringsProvider);
    final profile = ref.watch(teacherProfileProvider).valueOrNull;
    final classes = ref.watch(myClassesProvider).valueOrNull ?? const [];
    final isAr = ref.watch(localeProvider).languageCode == 'ar';
    final name = profile?.name(s.lang).trim() ?? '';
    final subjects = <String>{for (final c in classes) ...subjectChoices(c, s.lang)}.toList();

    return SlidingPanelPage(
      onRefresh: () async {
        ref.invalidate(teacherProfileProvider);
        ref.invalidate(myClassesProvider);
      },
      header: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const TopBar(start: SizedBox()),
          TopTitle(s.t('teacher.tab.account')),
        ],
      ),
      children: [
        Material(
          color: TeacherColors.cell(context),
          borderRadius: BorderRadius.circular(22),
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Row(
              children: [
                InitialsAvatar(
                  name: profile == null ? '?' : '${profile.firstNameEn} ${profile.lastNameEn}',
                  size: 58,
                ),
                const SizedBox(width: 14),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        name.isEmpty ? '—' : name,
                        style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w600),
                      ),
                      Text(
                        [
                          s.t('teacher.role'),
                          if (profile?.specialization != null &&
                              profile!.specialization!.isNotEmpty)
                            profile.specialization!
                          else if (subjects.isNotEmpty)
                            subjects.join(', '),
                        ].join(' · '),
                        style: TextStyle(fontSize: 15, color: TeacherColors.muted(context)),
                      ),
                      if (principal != null && principal.roles.length > 1)
                        Padding(
                          padding: const EdgeInsets.only(top: 2),
                          child: Text(
                            '${s.t('account.roles')}: ${principal.roles.join(', ')}',
                            style: TextStyle(fontSize: 13, color: TeacherColors.muted(context)),
                          ),
                        ),
                    ],
                  ),
                ),
              ],
            ),
          ),
        ),
        if (classes.isNotEmpty) ...[
          PanelSection(s.t('teacher.myClasses')),
          PanelGroup(
            indent: 66,
            children: [
              for (var i = 0; i < classes.length; i++)
                PanelRow(
                  leading: ClassBadge(
                    code: classCode(classes[i]),
                    color: TeacherColors.badges[i % TeacherColors.badges.length],
                  ),
                  title: classes[i].label(s.lang),
                  subtitle: [
                    if (classes[i].anySubject) s.t('teacher.classTeacher'),
                    s.f('teacher.studentCount', {'n': '${classes[i].studentCount}'}),
                  ].join(' · '),
                  chevron: true,
                  onTap: () => Navigator.of(context).push(
                    MaterialPageRoute<void>(
                      builder: (_) => TeacherClassDetailScreen(teacherClass: classes[i]),
                    ),
                  ),
                ),
            ],
          ),
        ],
        PanelSection(s.t('teacher.settings')),
        PanelGroup(
          indent: 58,
          children: [
            PanelRow(
              leading: const _SettingIcon(icon: Icons.language, color: SchoolBrand.shade600),
              title: s.t('teacher.language'),
              trailing: Text(
                isAr ? s.t('common.arabic') : s.t('common.english'),
                style: TextStyle(fontSize: 16, color: TeacherColors.muted(context)),
              ),
              chevron: true,
              onTap: () => ref.read(localeProvider.notifier).toggle(),
            ),
            const AppLockTile(),
            if (ref.watch(identityFormProvider) != null)
              PanelRow(
                leading: const _SettingIcon(
                  icon: Icons.key_outlined,
                  color: SchoolLight.successStrong,
                ),
                title: s.t('twoStep.title'),
                chevron: true,
                onTap: () => Navigator.of(
                  context,
                ).push(MaterialPageRoute<void>(builder: (_) => const TwoStepScreen())),
              ),
          ],
        ),
        const SizedBox(height: 22),
        PanelGroup(
          children: [
            InkWell(
              onTap: () => ref.read(authControllerProvider.notifier).logout(),
              child: Padding(
                padding: const EdgeInsets.symmetric(vertical: 14),
                child: Text(
                  s.t('common.signOut'),
                  textAlign: TextAlign.center,
                  style: TextStyle(
                    fontSize: 17,
                    fontWeight: FontWeight.w600,
                    color: TeacherColors.danger(context),
                  ),
                ),
              ),
            ),
          ],
        ),
      ],
    );
  }
}

class _SettingIcon extends StatelessWidget {
  const _SettingIcon({required this.icon, required this.color});

  final IconData icon;
  final Color color;

  @override
  Widget build(BuildContext context) => Container(
    width: 30,
    height: 30,
    decoration: BoxDecoration(color: color, borderRadius: BorderRadius.circular(8)),
    child: Icon(icon, size: 18, color: Colors.white),
  );
}
