'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Button, Field, Input, Select, Spinner, useToast } from '@munaxa/ui';
import { Shell, usePrincipal } from '@/components/shell';
import { useI18n } from '@/components/i18n-provider';
import { useConfirm } from '@/components/confirm';
import { PageTitle, SideForm, WithSidePanel } from '@/components/side-form';
import { TimeCounter } from '@/components/time-counter';
import { campusesApi, schoolsApi, type Campus } from '@/lib/structure';
import {
  classTimesApi,
  previewDay,
  type ClassBreakRule,
  type ClassDay,
  type ClassTimes,
  type ClassTimesGrade,
  type ClassTimesInput,
} from '@/lib/class-times';

const fill = (text: string, values: Record<string, string | number>) =>
  Object.entries(values).reduce((s, [k, v]) => s.replaceAll(`{${k}}`, String(v)), text);

const blank = (): ClassTimesInput => ({
  name: '',
  firstClassStart: '08:00',
  classCount: 7,
  classMinutes: 45,
  minutesBetweenClasses: 5,
  breaks: [{ kind: 'LUNCH', afterClass: 3, minutes: 30 }],
  gradeIds: [],
});

/**
 * Class times (owner, 26 Dec 2026). For each grade, or several grades together, the school sets
 * when the first class starts, how many classes a day and how long each is, the minutes between
 * classes, and its breaks and lunch with the class each comes after. The Timetable takes new
 * classes' times from here, and the Student app shows the real breaks.
 */
export default function ClassTimesPage() {
  const toast = useToast();
  const confirm = useConfirm();
  const principal = usePrincipal();
  const { t, locale } = useI18n();
  const canManage = principal.permissions.includes('timetable:manage') || principal.isPlatform;

  const [campuses, setCampuses] = useState<(Campus & { schoolName: string })[]>([]);
  const [campusId, setCampusId] = useState('');
  const [grades, setGrades] = useState<ClassTimesGrade[]>([]);
  const [sets, setSets] = useState<ClassTimes[]>([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<{ id: string | null; form: ClassTimesInput } | null>(null);
  const [busy, setBusy] = useState(false);

  const gradeName = useCallback(
    (g: { nameEn: string; nameAr: string }) => (locale === 'ar' ? g.nameAr || g.nameEn : g.nameEn),
    [locale],
  );

  // Every campus of every school, so a school with one campus lands straight on it.
  useEffect(() => {
    void (async () => {
      try {
        const schools = await schoolsApi.list();
        const lists = await Promise.all(
          schools.map(async (s) =>
            (await campusesApi.list(s.id)).map((c) => ({ ...c, schoolName: s.nameEn })),
          ),
        );
        const all = lists.flat();
        setCampuses(all);
        setCampusId((cur) => cur || all[0]?.id || '');
      } catch (e) {
        toast.error(e instanceof Error ? e.message : 'Failed to load');
      } finally {
        setLoading(false);
      }
    })();
  }, [toast]);

  const reload = useCallback(async () => {
    if (!campusId) return;
    try {
      const got = await classTimesApi.list(campusId);
      setGrades(got.grades);
      setSets(got.classTimes);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to load');
    }
  }, [campusId, toast]);

  useEffect(() => {
    setEditing(null);
    void reload();
  }, [reload]);

  async function save() {
    if (!editing) return;
    setBusy(true);
    try {
      const form = { ...editing.form, name: editing.form.name.trim() || t('classTimes.title') };
      if (editing.id) await classTimesApi.update(editing.id, form);
      else await classTimesApi.create(campusId, form);
      setEditing(null);
      await reload();
      toast.success(t('common.saved'));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to save');
    } finally {
      setBusy(false);
    }
  }

  async function remove(set: ClassTimes) {
    if (!(await confirm({ description: t('classTimes.deleteConfirm') }))) return;
    setBusy(true);
    try {
      await classTimesApi.remove(set.id);
      if (editing?.id === set.id) setEditing(null);
      await reload();
      toast.success(t('classTimes.deleted'));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to delete');
    } finally {
      setBusy(false);
    }
  }

  const without = grades.filter((g) => !g.classTimesId);
  const multiCampus = campuses.length > 1;

  if (loading) {
    return (
      <Shell>
        <Spinner />
      </Shell>
    );
  }

  return (
    <Shell>
      <div className="w-full space-y-6">
        <PageTitle
          title={t('classTimes.title')}
          subtitle={t('classTimes.subtitle')}
          actions={
            canManage && campusId ? (
              <Button onClick={() => setEditing({ id: null, form: blank() })} disabled={busy}>
                {t('classTimes.add')}
              </Button>
            ) : null
          }
        />

        {multiCampus ? (
          <div className="school-bar max-w-md">
            <Field label={t('classTimes.campus')}>
              <Select value={campusId} onChange={(e) => setCampusId(e.target.value)}>
                {campuses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.schoolName} · {c.nameEn}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
        ) : null}

        {!campusId ? (
          <p className="text-muted-foreground text-sm">{t('classTimes.pickCampus')}</p>
        ) : (
          <WithSidePanel
            panel={
              editing ? (
                <ClassTimesForm
                  key={editing.id ?? 'new'}
                  title={editing.id ? t('classTimes.editTitle') : t('classTimes.addTitle')}
                  value={editing.form}
                  onChange={(form) => setEditing((cur) => (cur ? { ...cur, form } : cur))}
                  grades={grades}
                  sets={sets}
                  editingId={editing.id}
                  gradeName={gradeName}
                  busy={busy}
                  onSubmit={() => void save()}
                  onCancel={() => setEditing(null)}
                />
              ) : undefined
            }
          >
            {sets.length === 0 ? (
              <div className="school-panel p-6">
                <p className="text-muted-foreground text-sm">{t('classTimes.none')}</p>
              </div>
            ) : (
              sets.map((set) => (
                <section key={set.id} className="school-panel space-y-4 p-5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1">
                      <h2 className="text-lg font-semibold">{set.name}</h2>
                      <p className="text-muted-foreground text-sm">
                        {set.gradeIds.length
                          ? grades
                              .filter((g) => set.gradeIds.includes(g.id))
                              .map(gradeName)
                              .join(' · ')
                          : t('classTimes.noGrades')}
                      </p>
                    </div>
                    {canManage ? (
                      <div className="flex gap-2">
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={busy}
                          onClick={() =>
                            setEditing({
                              id: set.id,
                              form: {
                                name: set.name,
                                firstClassStart: set.firstClassStart,
                                classCount: set.classCount,
                                classMinutes: set.classMinutes,
                                minutesBetweenClasses: set.minutesBetweenClasses,
                                breaks: set.breaks,
                                gradeIds: set.gradeIds,
                              },
                            })
                          }
                        >
                          {t('classTimes.change')}
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={busy}
                          onClick={() => void remove(set)}
                        >
                          {t('classTimes.delete')}
                        </Button>
                      </div>
                    ) : null}
                  </div>
                  <DayStrip day={set.day} />
                </section>
              ))
            )}

            {without.length && grades.length ? (
              <p className="text-muted-foreground text-sm">
                {fill(t('classTimes.withoutTimes'), {
                  list: without.map(gradeName).join(' · '),
                })}
              </p>
            ) : null}
          </WithSidePanel>
        )}
      </div>
    </Shell>
  );
}

/** The day as a row of classes with the breaks and lunch between them. */
function DayStrip({ day }: { day: ClassDay }) {
  const { t } = useI18n();
  const breakAfter = new Map(day.breaks.map((b) => [b.afterClass, b]));
  const last = day.classes[day.classes.length - 1];
  return (
    <div className="space-y-2">
      <ol className="flex flex-wrap gap-2">
        {day.classes.map((c) => {
          const b = breakAfter.get(c.classNumber);
          return (
            <li key={c.classNumber} className="contents">
              <span className="bg-primary-50 text-foreground dark:bg-primary-900/40 rounded-md px-2.5 py-1.5 text-sm">
                <span className="font-medium">
                  {fill(t('classTimes.classN'), { n: c.classNumber })}
                </span>{' '}
                <span className="text-muted-foreground tabular-nums" dir="ltr">
                  {c.startTime}–{c.endTime}
                </span>
              </span>
              {b ? (
                <span
                  className={
                    b.kind === 'LUNCH'
                      ? 'bg-primary-800 rounded-md px-2.5 py-1.5 text-sm text-white'
                      : 'border-primary-300 rounded-md border border-dashed px-2.5 py-1.5 text-sm'
                  }
                >
                  <span className="font-medium">
                    {b.kind === 'LUNCH' ? t('classTimes.kindLunch') : t('classTimes.kindBreak')}
                  </span>{' '}
                  <span className="tabular-nums opacity-80" dir="ltr">
                    {b.startTime}–{b.endTime}
                  </span>
                </span>
              ) : null}
            </li>
          );
        })}
      </ol>
      {last ? (
        <p className="text-muted-foreground text-sm">
          {fill(t('classTimes.ends'), { time: last.endTime })}
        </p>
      ) : null}
    </div>
  );
}

function ClassTimesForm({
  title,
  value,
  onChange,
  grades,
  sets,
  editingId,
  gradeName,
  busy,
  onSubmit,
  onCancel,
}: {
  title: string;
  value: ClassTimesInput;
  onChange: (next: ClassTimesInput) => void;
  grades: ClassTimesGrade[];
  sets: ClassTimes[];
  editingId: string | null;
  gradeName: (g: ClassTimesGrade) => string;
  busy: boolean;
  onSubmit: () => void;
  onCancel: () => void;
}) {
  const { t } = useI18n();
  const set = (patch: Partial<ClassTimesInput>) => onChange({ ...value, ...patch });
  const setBreak = (i: number, patch: Partial<ClassBreakRule>) =>
    set({ breaks: value.breaks.map((b, j) => (j === i ? { ...b, ...patch } : b)) });
  const day = useMemo(() => previewDay(value), [value]);
  const setName = (id: string | null) => sets.find((s) => s.id === id)?.name ?? '';
  const afterOptions = Array.from({ length: Math.max(0, value.classCount - 1) }, (_, i) => i + 1);
  const usedAfter = new Set(value.breaks.map((b) => b.afterClass));
  const nextFree = afterOptions.find((n) => !usedAfter.has(n));
  const num = (v: string) => (v === '' ? 0 : Math.max(0, Math.floor(Number(v)) || 0));

  return (
    <SideForm
      title={title}
      onSubmit={onSubmit}
      onCancel={onCancel}
      submitLabel={t('common.save')}
      busy={busy}
      disabled={!day}
    >
      <Field label={t('classTimes.name')}>
        <Input
          value={value.name}
          placeholder={t('classTimes.namePlaceholder')}
          maxLength={80}
          onChange={(e) => set({ name: e.target.value })}
        />
      </Field>

      <fieldset className="space-y-1.5">
        <legend className="text-sm font-medium">{t('classTimes.grades')}</legend>
        <div className="grid grid-cols-2 gap-1.5">
          {grades.map((g) => {
            const checked = value.gradeIds.includes(g.id);
            const elsewhere =
              g.classTimesId && g.classTimesId !== editingId ? g.classTimesId : null;
            return (
              <label key={g.id} className="flex items-start gap-2 text-sm">
                <input
                  type="checkbox"
                  className="mt-0.5"
                  checked={checked}
                  onChange={() =>
                    set({
                      gradeIds: checked
                        ? value.gradeIds.filter((id) => id !== g.id)
                        : [...value.gradeIds, g.id],
                    })
                  }
                />
                <span>
                  {gradeName(g)}
                  {elsewhere && !checked ? (
                    <span className="text-muted-foreground block text-xs">
                      {fill(t('classTimes.inOther'), { name: setName(elsewhere) })}
                    </span>
                  ) : null}
                </span>
              </label>
            );
          })}
        </div>
        <p className="text-muted-foreground text-xs">{t('classTimes.gradesHelp')}</p>
      </fieldset>

      <Field label={t('classTimes.firstClassStart')}>
        <TimeCounter value={value.firstClassStart} onChange={(v) => set({ firstClassStart: v })} />
      </Field>
      <div className="grid grid-cols-2 gap-2">
        <Field label={t('classTimes.classCount')}>
          <Input
            type="number"
            min={1}
            max={16}
            value={value.classCount || ''}
            onChange={(e) => {
              const classCount = num(e.target.value);
              set({
                classCount,
                breaks: value.breaks.filter((b) => b.afterClass < classCount),
              });
            }}
          />
        </Field>
        <Field label={t('classTimes.classMinutes')}>
          <Input
            type="number"
            min={5}
            max={240}
            value={value.classMinutes || ''}
            onChange={(e) => set({ classMinutes: num(e.target.value) })}
          />
        </Field>
      </div>
      <Field label={t('classTimes.minutesBetween')}>
        <Input
          type="number"
          min={0}
          max={60}
          value={value.minutesBetweenClasses}
          onChange={(e) => set({ minutesBetweenClasses: num(e.target.value) })}
        />
      </Field>

      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">{t('classTimes.breaks')}</legend>
        {value.breaks.length === 0 ? (
          <p className="text-muted-foreground text-sm">{t('classTimes.noBreaks')}</p>
        ) : null}
        {value.breaks.length ? (
          <div className="text-muted-foreground grid grid-cols-[1fr_1fr_5rem_2.25rem] gap-2 text-xs">
            <span />
            <span>{t('classTimes.afterClass')}</span>
            <span>{t('classTimes.minutes')}</span>
            <span />
          </div>
        ) : null}
        {value.breaks.map((b, i) => (
          <div key={i} className="grid grid-cols-[1fr_1fr_5rem_2.25rem] items-center gap-2">
            <Select
              value={b.kind}
              aria-label={t('classTimes.breaks')}
              onChange={(e) => setBreak(i, { kind: e.target.value as ClassBreakRule['kind'] })}
            >
              <option value="BREAK">{t('classTimes.kindBreak')}</option>
              <option value="LUNCH">{t('classTimes.kindLunch')}</option>
            </Select>
            <Select
              value={String(b.afterClass)}
              aria-label={t('classTimes.afterClass')}
              onChange={(e) => setBreak(i, { afterClass: Number(e.target.value) })}
            >
              {afterOptions
                .filter((n) => n === b.afterClass || !usedAfter.has(n))
                .map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
            </Select>
            <Input
              type="number"
              min={5}
              max={180}
              aria-label={t('classTimes.minutes')}
              value={b.minutes || ''}
              onChange={(e) => setBreak(i, { minutes: num(e.target.value) })}
            />
            <Button
              type="button"
              size="sm"
              variant="ghost"
              aria-label={t('classTimes.removeBreak')}
              title={t('classTimes.removeBreak')}
              onClick={() => set({ breaks: value.breaks.filter((_, j) => j !== i) })}
            >
              <span aria-hidden>×</span>
            </Button>
          </div>
        ))}
        {nextFree ? (
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() =>
              set({
                breaks: [...value.breaks, { kind: 'BREAK', afterClass: nextFree, minutes: 15 }],
              })
            }
          >
            {t('classTimes.addBreak')}
          </Button>
        ) : null}
      </fieldset>

      <div className="space-y-2 border-t border-border pt-3">
        <h4 className="text-sm font-medium">{t('classTimes.preview')}</h4>
        {day ? (
          <DayStrip day={day} />
        ) : (
          <p className="text-muted-foreground text-sm">{t('classTimes.previewInvalid')}</p>
        )}
      </div>
    </SideForm>
  );
}
