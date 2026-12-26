import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../data/teacher/teacher_api.dart';
import '../../l10n/strings.dart';
import 'teacher_class_detail_screen.dart';
import 'teacher_hand_ins_screen.dart';
import 'teacher_providers.dart';
import 'teacher_ui.dart';

/// Today: the teacher's day from the published plan. The teal top holds a strip of the day's
/// periods (finished ones faded, the current one gold, cancelled ones crossed out); the panel
/// shows the lesson happening now with its time left, the day's lessons with free gaps, and the
/// homework still to check. Other days are a tap away on the arrows beside the date.
class TeacherTodayTab extends ConsumerStatefulWidget {
  const TeacherTodayTab({super.key});

  @override
  ConsumerState<TeacherTodayTab> createState() => _TeacherTodayTabState();
}

/// Minutes since midnight of an "HH:mm" time, or null.
int? _minutes(String hhmm) {
  final m = RegExp(r'^(\d{1,2}):(\d{2})').firstMatch(hhmm);
  if (m == null) return null;
  return int.parse(m.group(1)!) * 60 + int.parse(m.group(2)!);
}

enum _LessonState { done, now, later, cancelled }

class _TeacherTodayTabState extends ConsumerState<TeacherTodayTab> {
  DateTime _day = DateTime.now();

  void _shift(int days) => setState(() => _day = _day.add(Duration(days: days)));

  bool get _isToday => DateUtils.isSameDay(_day, DateTime.now());

  bool get _isPast => DateUtils.dateOnly(_day).isBefore(DateUtils.dateOnly(DateTime.now()));

  _LessonState _state(TeacherLesson l, TeacherDay day) {
    if (l.cancelled) return _LessonState.cancelled;
    if (_isPast) return _LessonState.done;
    if (!_isToday) return _LessonState.later;
    final cur = day.current;
    if (cur != null && cur.classNumber == l.classNumber && cur.sectionId == l.sectionId) {
      return _LessonState.now;
    }
    final now = TimeOfDay.now();
    final end = _minutes(l.endTime);
    if (end != null && end <= now.hour * 60 + now.minute) return _LessonState.done;
    return _LessonState.later;
  }

  void _open(TeacherLesson l, {int tab = 0}) {
    final classes = ref.read(myClassesProvider).valueOrNull ?? const <TeacherClass>[];
    final c = classes.where((c) => c.sectionId == l.sectionId).firstOrNull;
    if (c == null) return;
    Navigator.of(context)
        .push(
          MaterialPageRoute<void>(
            builder: (_) => TeacherClassDetailScreen(
              teacherClass: c,
              period: l.classNumber,
              date: _day,
              initialTab: tab,
            ),
          ),
        )
        .then((_) {
          ref.invalidate(teacherDayProvider(TeacherApi.isoDate(_day)));
          ref.invalidate(allHomeworkProvider);
        });
  }

  String _greeting(AppStrings s) {
    final h = DateTime.now().hour;
    return s.t(
      h < 12 ? 'teacher.goodMorning' : (h < 17 ? 'teacher.goodAfternoon' : 'teacher.goodEvening'),
    );
  }

  @override
  Widget build(BuildContext context) {
    final s = ref.watch(stringsProvider);
    final key = TeacherApi.isoDate(_day);
    final dayAsync = ref.watch(teacherDayProvider(key));
    final profile = ref.watch(teacherProfileProvider).valueOrNull;
    final classes = ref.watch(myClassesProvider).valueOrNull ?? const <TeacherClass>[];
    final day = dayAsync.valueOrNull;
    final rtl = Directionality.of(context) == TextDirection.rtl;
    final firstName = profile == null
        ? ''
        : (s.lang == 'ar' ? profile.firstNameAr : profile.firstNameEn).trim();

    final header = Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        TopBar(
          start: Row(
            children: [
              _DayArrow(
                icon: rtl ? Icons.chevron_right : Icons.chevron_left,
                tooltip: s.t('teacher.prevDay'),
                onTap: () => _shift(-1),
              ),
              Flexible(
                child: InkWell(
                  onTap: _isToday ? null : () => setState(() => _day = DateTime.now()),
                  child: Padding(
                    padding: const EdgeInsets.symmetric(horizontal: 4, vertical: 6),
                    child: TopEyebrow(
                      _isToday
                          ? longDay(_day, s.lang)
                          : '${longDay(_day, s.lang)} · ${s.t('teacher.backToToday')}',
                    ),
                  ),
                ),
              ),
              _DayArrow(
                icon: rtl ? Icons.chevron_left : Icons.chevron_right,
                tooltip: s.t('teacher.nextDay'),
                onTap: () => _shift(1),
              ),
            ],
          ),
          end: const TopBell(),
        ),
        TopTitle(
          _isToday
              ? (firstName.isEmpty ? _greeting(s) : '${_greeting(s)}, $firstName')
              : weekdayName(_day, s.lang),
        ),
        if (day != null && day.lessons.isNotEmpty)
          _PeriodStrip(lessons: day.lessons, stateOf: (l) => _state(l, day))
        else
          TopChip(s.t('teacher.noLessons')),
      ],
    );

    final children = <Widget>[];
    if (dayAsync.isLoading && day == null) {
      children.add(
        const Padding(
          padding: EdgeInsets.all(32),
          child: Center(child: CircularProgressIndicator()),
        ),
      );
    } else if (dayAsync.hasError && day == null) {
      children.add(
        PanelNote(
          s.t('common.loadError'),
          retryLabel: s.t('common.retry'),
          onRetry: () => ref.invalidate(teacherDayProvider(key)),
        ),
      );
    } else if (day != null) {
      final now = day.lessons.where((l) => _state(l, day) == _LessonState.now).firstOrNull;
      final next = _isToday
          ? day.lessons.where((l) => _state(l, day) == _LessonState.later).firstOrNull
          : null;
      final lead = now ?? next;
      if (lead != null) {
        children.add(
          _NowCard(
            lesson: lead,
            isNow: now != null,
            onAttendance: () => _open(lead),
            onHomework: () => _open(lead, tab: 1),
            onMarks: () => _open(lead, tab: 2),
          ),
        );
      }
      if (day.lessons.isEmpty) {
        children.add(PanelNote(s.t('teacher.noLessons')));
      } else {
        final count = day.lessons.where((l) => !l.cancelled).length;
        children.add(
          PanelSection(
            s.t(_isToday ? 'teacher.todaysLessons' : 'teacher.lessons'),
            action: s.f('teacher.lessonCount', {'n': '$count'}),
          ),
        );
        children.add(
          _LessonList(lessons: day.lessons, stateOf: (l) => _state(l, day), onTap: _open),
        );
      }
    }

    if (_isToday) {
      final homework = ref.watch(allHomeworkProvider).valueOrNull ?? const <TeacherHomework>[];
      final today = TeacherApi.isoDate(DateTime.now());
      int size(String sectionId) =>
          classes.where((c) => c.sectionId == sectionId).firstOrNull?.studentCount ?? 0;
      final toCheck = homework
          .where(
            (h) =>
                h.mine &&
                h.dueDate.length >= 10 &&
                h.dueDate.substring(0, 10).compareTo(today) <= 0,
          )
          .where((h) => h.markedCount < size(h.sectionId))
          .take(3)
          .toList();
      if (toCheck.isNotEmpty) {
        children.add(PanelSection(s.t('teacher.homeworkToCheck')));
        children.add(
          PanelGroup(
            indent: 66,
            children: [
              for (final h in toCheck)
                HomeworkRow(
                  homework: h,
                  classes: classes,
                  onTap: () => Navigator.of(context)
                      .push(
                        MaterialPageRoute<void>(builder: (_) => TeacherHandInsScreen(homework: h)),
                      )
                      .then((_) => ref.invalidate(allHomeworkProvider)),
                ),
            ],
          ),
        );
      }
    }

    return SlidingPanelPage(
      onRefresh: () async {
        ref.invalidate(teacherDayProvider(key));
        ref.invalidate(teacherProfileProvider);
        ref.invalidate(allHomeworkProvider);
      },
      header: header,
      children: children,
    );
  }
}

class _DayArrow extends StatelessWidget {
  const _DayArrow({required this.icon, required this.tooltip, required this.onTap});

  final IconData icon;
  final String tooltip;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) => IconButton(
    tooltip: tooltip,
    onPressed: onTap,
    visualDensity: VisualDensity.compact,
    padding: EdgeInsets.zero,
    constraints: const BoxConstraints(minWidth: 32, minHeight: 40),
    icon: Icon(icon, color: Colors.white.withValues(alpha: 0.82), size: 22),
  );
}

/// The day's periods in the teal top: number and start time, one box each.
class _PeriodStrip extends StatelessWidget {
  const _PeriodStrip({required this.lessons, required this.stateOf});

  final List<TeacherLesson> lessons;
  final _LessonState Function(TeacherLesson) stateOf;

  @override
  Widget build(BuildContext context) {
    final warm = TeacherColors.warm(context);
    final boxes = <Widget>[
      for (final l in lessons)
        Builder(
          builder: (context) {
            final st = stateOf(l);
            final now = st == _LessonState.now;
            final done = st == _LessonState.done;
            final fg = now
                ? TeacherColors.onWarm
                : Colors.white.withValues(alpha: done ? 0.7 : 0.88);
            final crossed = st == _LessonState.cancelled ? TextDecoration.lineThrough : null;
            return Opacity(
              opacity: st == _LessonState.cancelled ? 0.45 : 1,
              child: Container(
                width: 52,
                padding: const EdgeInsets.symmetric(vertical: 6),
                decoration: BoxDecoration(
                  color: now
                      ? warm
                      : (done ? Colors.white.withValues(alpha: 0.18) : Colors.transparent),
                  borderRadius: BorderRadius.circular(12),
                  border: Border.all(
                    color: now || done ? Colors.transparent : Colors.white.withValues(alpha: 0.28),
                  ),
                ),
                child: Column(
                  children: [
                    Text(
                      '${l.classNumber}',
                      style: TextStyle(
                        fontSize: 16,
                        fontWeight: FontWeight.w700,
                        color: fg,
                        decoration: crossed,
                      ),
                    ),
                    Text(
                      l.startTime,
                      style: TextStyle(
                        fontSize: 10.5,
                        fontWeight: FontWeight.w500,
                        color: fg,
                        decoration: crossed,
                      ),
                    ),
                  ],
                ),
              ),
            );
          },
        ),
    ];
    return SingleChildScrollView(
      scrollDirection: Axis.horizontal,
      child: Row(
        children: [
          for (var i = 0; i < boxes.length; i++) ...[if (i > 0) const SizedBox(width: 6), boxes[i]],
        ],
      ),
    );
  }
}

/// The big teal card: the lesson happening now (or next), time left, and its three actions.
class _NowCard extends ConsumerWidget {
  const _NowCard({
    required this.lesson,
    required this.isNow,
    required this.onAttendance,
    required this.onHomework,
    required this.onMarks,
  });

  final TeacherLesson lesson;
  final bool isNow;
  final VoidCallback onAttendance;
  final VoidCallback onHomework;
  final VoidCallback onMarks;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(stringsProvider);
    final start = _minutes(lesson.startTime);
    final end = _minutes(lesson.endTime);
    final t = TimeOfDay.now();
    final nowMin = t.hour * 60 + t.minute;
    double? progress;
    String? timeLine;
    if (start != null && end != null && end > start) {
      if (isNow) {
        progress = (nowMin - start) / (end - start);
        timeLine = s.f('teacher.minutesLeft', {'n': '${(end - nowMin).clamp(0, 999)}'});
      } else if (start > nowMin) {
        timeLine = s.f('teacher.startsIn', {'n': '${start - nowMin}'});
      }
    }
    final meta = [
      lesson.classLabel(s.lang),
      if (lesson.locationName != null && lesson.locationName!.isNotEmpty) lesson.locationName!,
    ].join(' · ');
    return Container(
      padding: const EdgeInsets.fromLTRB(18, 16, 18, 16),
      decoration: BoxDecoration(
        gradient: TeacherColors.lead(context),
        borderRadius: BorderRadius.circular(24),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              if (isNow) ...[const LiveDot(), const SizedBox(width: 8)],
              Expanded(
                child: Text(
                  s.f(isNow ? 'teacher.nowPeriod' : 'teacher.nextPeriod', {
                    'n': '${lesson.classNumber}',
                    'from': lesson.startTime,
                    'to': lesson.endTime,
                  }),
                  style: TextStyle(
                    color: Colors.white.withValues(alpha: 0.9),
                    fontSize: 14,
                    fontWeight: FontWeight.w600,
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(height: 6),
          Text(
            lesson.subject,
            style: const TextStyle(
              color: Colors.white,
              fontSize: 32,
              height: 1.15,
              fontWeight: FontWeight.w700,
              letterSpacing: -0.5,
            ),
          ),
          Text(
            meta,
            style: TextStyle(
              color: Colors.white.withValues(alpha: 0.85),
              fontSize: 14.5,
              fontWeight: FontWeight.w500,
            ),
          ),
          if (progress != null) ...[
            const SizedBox(height: 14),
            ThinBar(
              value: progress,
              height: 6,
              color: TeacherColors.warm(context),
              background: Colors.white.withValues(alpha: 0.2),
            ),
          ],
          if (timeLine != null) ...[
            const SizedBox(height: 6),
            Text(
              timeLine,
              style: TextStyle(
                color: Colors.white.withValues(alpha: 0.8),
                fontSize: 13,
                fontWeight: FontWeight.w500,
              ),
            ),
          ],
          const SizedBox(height: 14),
          Row(
            children: [
              Expanded(
                child: WhiteButton(
                  expand: true,
                  icon: Icons.check,
                  label: s.t(
                    lesson.attendanceTaken ? 'teacher.attendanceTaken' : 'teacher.takeAttendance',
                  ),
                  onPressed: onAttendance,
                ),
              ),
              const SizedBox(width: 8),
              GlassPillButton(icon: Icons.edit, label: s.t('teacher.marks'), onPressed: onMarks),
              const SizedBox(width: 8),
              GlassPillButton(
                icon: Icons.assignment_outlined,
                tooltip: s.t('teacher.homework'),
                onPressed: onHomework,
              ),
            ],
          ),
        ],
      ),
    );
  }
}

/// The day's lessons: times, period number, subject and class, and a status word.
class _LessonList extends ConsumerWidget {
  const _LessonList({required this.lessons, required this.stateOf, required this.onTap});

  final List<TeacherLesson> lessons;
  final _LessonState Function(TeacherLesson) stateOf;
  final void Function(TeacherLesson) onTap;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(stringsProvider);
    final rows = <Widget>[];
    TeacherLesson? prev;
    for (final l in lessons) {
      final gapFrom = prev == null ? null : _minutes(prev.endTime);
      final gapTo = _minutes(l.startTime);
      if (prev != null && gapFrom != null && gapTo != null && gapTo - gapFrom >= 10) {
        rows.add(
          Padding(
            padding: const EdgeInsetsDirectional.fromSTEB(74, 8, 16, 8),
            child: Row(
              children: [
                Icon(Icons.coffee_outlined, size: 15, color: TeacherColors.muted(context)),
                const SizedBox(width: 6),
                Text(
                  s.f('teacher.freeGap', {'from': prev.endTime, 'to': l.startTime}),
                  style: TextStyle(fontSize: 13.5, color: TeacherColors.muted(context)),
                ),
              ],
            ),
          ),
        );
      }
      rows.add(_lessonRow(context, s, l, stateOf(l)));
      prev = l;
    }
    return PanelGroup(indent: 112, children: rows);
  }

  Widget _lessonRow(BuildContext context, AppStrings s, TeacherLesson l, _LessonState st) {
    final muted = TeacherColors.muted(context);
    final now = st == _LessonState.now;
    final dim = st == _LessonState.done || st == _LessonState.cancelled;
    final status = switch (st) {
      _LessonState.now => StatusWord(s.t('teacher.now'), tone: StatusTone.gold),
      _LessonState.cancelled => StatusWord(s.t('teacher.cancelled')),
      _ when l.attendanceTaken => StatusWord(
        s.t('teacher.taken'),
        tone: StatusTone.good,
        icon: Icons.check,
      ),
      _ => null,
    };
    return Material(
      color: now ? TeacherColors.tint(context).withValues(alpha: 0.08) : Colors.transparent,
      child: InkWell(
        onTap: l.cancelled ? null : () => onTap(l),
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
          child: Row(
            children: [
              SizedBox(
                width: 46,
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.end,
                  children: [
                    Text(
                      l.startTime,
                      style: TextStyle(
                        fontSize: 15,
                        fontWeight: FontWeight.w600,
                        color: dim ? muted : null,
                      ),
                    ),
                    Text(l.endTime, style: TextStyle(fontSize: 12.5, color: muted)),
                  ],
                ),
              ),
              const SizedBox(width: 10),
              Container(
                width: 28,
                height: 28,
                alignment: Alignment.center,
                decoration: BoxDecoration(
                  color: now ? TeacherColors.warm(context) : TeacherColors.fill(context),
                  shape: BoxShape.circle,
                ),
                child: Text(
                  '${l.classNumber}',
                  style: TextStyle(
                    fontSize: 13,
                    fontWeight: FontWeight.w700,
                    color: now ? TeacherColors.onWarm : muted,
                  ),
                ),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      l.subject,
                      style: TextStyle(
                        fontSize: 17,
                        fontWeight: FontWeight.w600,
                        color: dim ? muted : null,
                        decoration: l.cancelled ? TextDecoration.lineThrough : null,
                      ),
                    ),
                    Text(
                      [
                        l.classLabel(s.lang),
                        if (l.locationName != null && l.locationName!.isNotEmpty) l.locationName!,
                      ].join(' · '),
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(fontSize: 15, color: muted),
                    ),
                  ],
                ),
              ),
              if (status != null) ...[const SizedBox(width: 8), status],
            ],
          ),
        ),
      ),
    );
  }
}

/// A homework row: class badge, title, subject and due day, and how many hand-ins are marked.
class HomeworkRow extends ConsumerWidget {
  const HomeworkRow({
    super.key,
    required this.homework,
    required this.classes,
    this.onTap,
    this.onDelete,
    this.showProgress = true,
  });

  final TeacherHomework homework;
  final List<TeacherClass> classes;
  final VoidCallback? onTap;

  /// Shown in a ••• menu when set (only for homework this teacher set).
  final VoidCallback? onDelete;
  final bool showProgress;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(stringsProvider);
    final c = classes.where((c) => c.sectionId == homework.sectionId).firstOrNull;
    final total = c?.studentCount ?? 0;
    final due = DateTime.tryParse(homework.dueDate);
    final colorIndex = classColorIndex(classes, homework.sectionId);
    final delete = onDelete;
    return PanelRow(
      onTap: onTap,
      chevron: delete == null,
      trailing: delete == null
          ? null
          : PopupMenuButton<String>(
              icon: Icon(Icons.more_horiz, color: TeacherColors.muted(context)),
              tooltip: s.t('teacher.more'),
              onSelected: (_) => delete(),
              itemBuilder: (_) => [
                PopupMenuItem(
                  value: 'delete',
                  child: Text(
                    s.t('teacher.delete'),
                    style: TextStyle(color: TeacherColors.danger(context)),
                  ),
                ),
              ],
            ),
      leading: ClassBadge(
        code: c == null ? '·' : classCode(c),
        color: TeacherColors.badges[colorIndex % TeacherColors.badges.length],
      ),
      title: homework.title,
      subtitle: [homework.subject, if (due != null) dueWords(s, due)].join(' · '),
      below: showProgress && total > 0
          ? Padding(
              padding: const EdgeInsets.only(top: 8),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  ConstrainedBox(
                    constraints: const BoxConstraints(maxWidth: 220),
                    child: ThinBar(value: homework.markedCount / total),
                  ),
                  const SizedBox(height: 4),
                  Text(
                    s.f('teacher.markedOf', {'n': '${homework.markedCount}', 'total': '$total'}),
                    style: TextStyle(fontSize: 13, color: TeacherColors.muted(context)),
                  ),
                ],
              ),
            )
          : null,
    );
  }
}

/// "due today", "due yesterday", "due tomorrow" or "due Tuesday, 29 Dec".
String dueWords(AppStrings s, DateTime due) {
  final today = DateUtils.dateOnly(DateTime.now());
  final d = DateUtils.dateOnly(DateTime(due.year, due.month, due.day));
  final diff = d.difference(today).inDays;
  if (diff == 0) return s.t('teacher.dueToday');
  if (diff == -1) return s.t('teacher.dueYesterday');
  if (diff == 1) return s.t('teacher.dueTomorrow');
  return s.f('teacher.dueOn', {'day': '${weekdayName(d, s.lang)}, ${shortDate(d, s.lang)}'});
}
