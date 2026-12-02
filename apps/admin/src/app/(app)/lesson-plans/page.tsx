'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Button,
  Dialog,
  EmptyState,
  Field,
  Input,
  PageHeader,
  Select,
  Skeleton,
  Textarea,
  cn,
  useToast,
} from '@munaxa/ui';
import { Shell } from '@/components/shell';
import { useI18n } from '@/components/i18n-provider';
import { useConfirm } from '@/components/confirm';
import { todayIso } from '@/components/classroom';
import {
  ApiError,
  classroomApi,
  className,
  fill,
  type LessonPlan,
  type TeacherClass,
} from '@/lib/classroom';

const DAY_MS = 24 * 60 * 60 * 1000;

function addDays(iso: string, days: number): string {
  return new Date(Date.parse(`${iso}T00:00:00.000Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

/** The Sunday that starts the week holding `iso` (the Jordanian school week starts on Sunday). */
function weekStartOf(iso: string): string {
  const day = new Date(`${iso}T00:00:00.000Z`).getUTCDay();
  return addDays(iso, -day);
}

function dayLabel(iso: string, locale: string): { weekday: string; date: string } {
  const d = new Date(`${iso}T00:00:00.000Z`);
  const tag = locale === 'ar' ? 'ar-JO' : 'en-GB';
  return {
    weekday: new Intl.DateTimeFormat(tag, { weekday: 'long', timeZone: 'UTC' }).format(d),
    date: new Intl.DateTimeFormat(tag, { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(
      d,
    ),
  };
}

type Editing = { mode: 'new'; date: string } | { mode: 'edit'; plan: LessonPlan };

/** Lesson plans: the teacher's own week of lessons, one column per day. */
export default function LessonPlansPage() {
  const { t, locale } = useI18n();
  const today = todayIso();
  const [weekStart, setWeekStart] = useState(() => weekStartOf(today));
  const [classes, setClasses] = useState<TeacherClass[] | null>(null);
  const [plans, setPlans] = useState<LessonPlan[] | null>(null);
  const [error, setError] = useState<'noTeacher' | 'failed' | null>(null);
  const [editing, setEditing] = useState<Editing | null>(null);

  const days = useMemo(
    () => Array.from({ length: 7 }, (_, i) => addDays(weekStart, i)),
    [weekStart],
  );

  const load = useCallback(() => {
    setPlans(null);
    classroomApi
      .lessonPlans(weekStart)
      .then(setPlans)
      .catch((e: unknown) =>
        setError(e instanceof ApiError && e.status === 403 ? 'noTeacher' : 'failed'),
      );
  }, [weekStart]);

  useEffect(() => {
    classroomApi
      .classes()
      .then(setClasses)
      .catch((e: unknown) =>
        setError(e instanceof ApiError && e.status === 403 ? 'noTeacher' : 'failed'),
      );
  }, []);
  useEffect(load, [load]);

  const byClass = useMemo(() => new Map((classes ?? []).map((c) => [c.sectionId, c])), [classes]);

  return (
    <Shell>
      <div className="mx-auto max-w-7xl space-y-6">
        <PageHeader
          title={t('lessonPlans.title')}
          description={t('lessonPlans.subtitle')}
          actions={
            classes && classes.length > 0 ? (
              <Button onClick={() => setEditing({ mode: 'new', date: today })}>
                {t('lessonPlans.new')}
              </Button>
            ) : undefined
          }
        />
        {error ? (
          <EmptyState
            title={error === 'noTeacher' ? t('classroom.noTeacher') : t('lessonPlans.failed')}
          />
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setWeekStart(addDays(weekStart, -7))}
                  aria-label={t('lessonPlans.prevWeek')}
                >
                  <span aria-hidden className="rtl:rotate-180">
                    ‹
                  </span>
                </Button>
                <Button
                  variant={weekStart === weekStartOf(today) ? 'secondary' : 'outline'}
                  size="sm"
                  onClick={() => setWeekStart(weekStartOf(today))}
                >
                  {t('lessonPlans.thisWeek')}
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setWeekStart(addDays(weekStart, 7))}
                  aria-label={t('lessonPlans.nextWeek')}
                >
                  <span aria-hidden className="rtl:rotate-180">
                    ›
                  </span>
                </Button>
                <span className="text-sm font-medium">
                  {dayLabel(days[0]!, locale).date} – {dayLabel(days[6]!, locale).date}
                </span>
              </div>
              {plans ? (
                <span className="text-muted-foreground text-sm">
                  {fill(t('lessonPlans.planned'), { n: plans.length })}
                </span>
              ) : null}
            </div>

            {plans === null ? (
              <Skeleton className="h-72 rounded-[1.25rem]" />
            ) : (
              <div className="school-stagger grid gap-3 md:grid-cols-7">
                {days.map((day) => {
                  const label = dayLabel(day, locale);
                  const mine = plans.filter((p) => p.date.slice(0, 10) === day);
                  const isToday = day === today;
                  return (
                    <section
                      key={day}
                      aria-label={`${label.weekday} ${label.date}`}
                      className={cn(
                        'school-card bg-card flex min-h-40 flex-col gap-2 border p-3',
                        isToday && 'border-primary ring-primary/30 ring-2',
                      )}
                    >
                      <header className="flex items-baseline justify-between gap-2">
                        <span className="text-sm font-semibold">{label.weekday}</span>
                        <span
                          className={cn(
                            'text-xs whitespace-nowrap',
                            isToday
                              ? 'bg-primary text-primary-foreground rounded-full px-2 py-0.5'
                              : 'text-muted-foreground',
                          )}
                        >
                          {label.date}
                        </span>
                      </header>
                      {mine.length === 0 ? (
                        <p className="text-muted-foreground text-xs">{t('lessonPlans.nothing')}</p>
                      ) : (
                        mine.map((p) => {
                          const c = byClass.get(p.sectionId);
                          return (
                            <button
                              key={p.id}
                              type="button"
                              onClick={() => setEditing({ mode: 'edit', plan: p })}
                              className="school-lift bg-primary/8 hover:bg-primary/12 focus-visible:ring-ring rounded-xl border border-transparent p-2.5 text-start outline-none focus-visible:ring-2"
                            >
                              <span className="text-primary block text-[11px] font-semibold">
                                {p.classNumber
                                  ? `${fill(t('lessonPlans.lessonShort'), { n: p.classNumber })} · `
                                  : ''}
                                {c ? className(c, locale) : ''}
                              </span>
                              <span className="block text-sm leading-snug font-medium">
                                {p.title}
                              </span>
                              <span className="text-muted-foreground block text-xs">
                                {p.subject}
                              </span>
                            </button>
                          );
                        })
                      )}
                      {classes && classes.length > 0 ? (
                        <button
                          type="button"
                          onClick={() => setEditing({ mode: 'new', date: day })}
                          className="text-muted-foreground hover:text-primary mt-auto rounded-lg border border-dashed py-1.5 text-xs"
                          aria-label={`${t('lessonPlans.new')}: ${label.weekday} ${label.date}`}
                        >
                          +
                        </button>
                      ) : null}
                    </section>
                  );
                })}
              </div>
            )}
          </>
        )}
      </div>
      {editing && classes ? (
        <PlanDialog
          editing={editing}
          classes={classes}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            load();
          }}
        />
      ) : null}
    </Shell>
  );
}

function PlanDialog({
  editing,
  classes,
  onClose,
  onSaved,
}: {
  editing: Editing;
  classes: TeacherClass[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const { t, locale } = useI18n();
  const toast = useToast();
  const confirm = useConfirm();
  const plan = editing.mode === 'edit' ? editing.plan : null;
  const [form, setForm] = useState({
    sectionId: plan?.sectionId ?? classes[0]?.sectionId ?? '',
    subject: plan?.subject ?? classes[0]?.subjects[0] ?? '',
    date: plan ? plan.date.slice(0, 10) : editing.mode === 'new' ? editing.date : todayIso(),
    classNumber: plan?.classNumber ? String(plan.classNumber) : '',
    title: plan?.title ?? '',
    objectives: plan?.objectives ?? '',
    notes: plan?.notes ?? '',
  });
  const [busy, setBusy] = useState(false);
  const cls = classes.find((c) => c.sectionId === form.sectionId);

  const save = async () => {
    if (!form.sectionId || !form.subject.trim() || !form.title.trim()) {
      toast.error(t('lessonPlans.fill'));
      return;
    }
    setBusy(true);
    try {
      const common = {
        date: form.date,
        ...(form.classNumber ? { classNumber: Number(form.classNumber) } : {}),
        title: form.title.trim(),
        objectives: form.objectives,
        notes: form.notes,
      };
      if (plan)
        await classroomApi.updateLessonPlan(plan.id, {
          ...common,
          classNumber: form.classNumber ? Number(form.classNumber) : null,
        });
      else
        await classroomApi.createLessonPlan({
          ...common,
          sectionId: form.sectionId,
          subject: form.subject.trim(),
        });
      toast.success(t('lessonPlans.saved'));
      onSaved();
    } catch {
      toast.error(t('lessonPlans.failed'));
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!plan) return;
    const ok = await confirm({ title: t('lessonPlans.deleteConfirm') });
    if (!ok) return;
    setBusy(true);
    try {
      await classroomApi.deleteLessonPlan(plan.id);
      toast.success(t('lessonPlans.deleted'));
      onSaved();
    } catch {
      toast.error(t('lessonPlans.failed'));
      setBusy(false);
    }
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title={plan ? t('lessonPlans.edit') : t('lessonPlans.new')}
      footer={
        <>
          {plan ? (
            <Button
              variant="destructive"
              onClick={() => void remove()}
              disabled={busy}
              className="me-auto"
            >
              {t('lessonPlans.delete')}
            </Button>
          ) : null}
          <Button variant="outline" onClick={onClose} disabled={busy}>
            {t('common.cancel')}
          </Button>
          <Button onClick={() => void save()} disabled={busy}>
            {plan ? t('lessonPlans.save') : t('lessonPlans.create')}
          </Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t('lessonPlans.class')}>
          <Select
            value={form.sectionId}
            disabled={Boolean(plan)}
            onChange={(e) => {
              const next = classes.find((c) => c.sectionId === e.target.value);
              setForm({ ...form, sectionId: e.target.value, subject: next?.subjects[0] ?? '' });
            }}
          >
            {classes.map((c) => (
              <option key={c.sectionId} value={c.sectionId}>
                {className(c, locale)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t('lessonPlans.subject')}>
          {cls && !cls.anySubject && cls.subjects.length > 0 ? (
            <Select
              value={form.subject}
              disabled={Boolean(plan)}
              onChange={(e) => setForm({ ...form, subject: e.target.value })}
            >
              {cls.subjects.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </Select>
          ) : (
            <Input
              value={form.subject}
              disabled={Boolean(plan)}
              maxLength={120}
              onChange={(e) => setForm({ ...form, subject: e.target.value })}
            />
          )}
        </Field>
        <Field label={t('lessonPlans.date')}>
          <Input
            type="date"
            value={form.date}
            onChange={(e) => setForm({ ...form, date: e.target.value })}
          />
        </Field>
        <Field label={t('lessonPlans.lesson')}>
          <Input
            type="number"
            min={1}
            max={12}
            value={form.classNumber}
            onChange={(e) => setForm({ ...form, classNumber: e.target.value })}
          />
        </Field>
        <Field label={t('lessonPlans.planTitle')} className="sm:col-span-2">
          <Input
            value={form.title}
            maxLength={200}
            onChange={(e) => setForm({ ...form, title: e.target.value })}
          />
        </Field>
        <Field label={t('lessonPlans.objectives')} className="sm:col-span-2">
          <Textarea
            rows={3}
            value={form.objectives}
            maxLength={2000}
            onChange={(e) => setForm({ ...form, objectives: e.target.value })}
          />
        </Field>
        <Field label={t('lessonPlans.notes')} className="sm:col-span-2">
          <Textarea
            rows={3}
            value={form.notes}
            maxLength={4000}
            onChange={(e) => setForm({ ...form, notes: e.target.value })}
          />
        </Field>
      </div>
    </Dialog>
  );
}
