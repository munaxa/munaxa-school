'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Shell } from '@/components/shell';
import { useI18n } from '@/components/i18n-provider';
import { useConfirm } from '@/components/confirm';
import { RowMenu, type RowMenuItem } from '@/components/table-parts';
import { examSchedulesApi, type ExamSchedule } from '@/lib/class-news';
import { sectionsApi, type Section } from '@/lib/structure';
import { subjectsApi, type Subject } from '@/lib/scheduling';
import {
  Badge,
  Button,
  EmptyState,
  Field,
  Input,
  PageHeader,
  Select,
  TBody,
  TD,
  TH,
  THead,
  TR,
  Table,
  Textarea,
} from '@munaxa/ui';

interface Row {
  date: string;
  subject: string;
  material: string;
}

interface Form {
  gradeId: string;
  title: string;
  rows: Row[];
}

const EMPTY_ROW: Row = { date: '', subject: '', material: '' };
const EMPTY: Form = { gradeId: '', title: '', rows: [EMPTY_ROW] };

/**
 * Exam schedules (owner, 26 Dec 2026): the exam sheet schools send on WhatsApp. For each grade the
 * office lists the exam days, the subject and what to study. Students and parents of every class
 * in the grade see it once it is published, with one alert; changes after that show without one.
 */
export default function ExamSchedulesPage() {
  const { t, locale } = useI18n();
  const confirm = useConfirm();
  const [sections, setSections] = useState<Section[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [list, setList] = useState<ExamSchedule[]>([]);
  const [form, setForm] = useState<Form>(EMPTY);
  const [editing, setEditing] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const grades = useMemo(() => {
    const byId = new Map<string, { id: string; name: string; level: number }>();
    for (const s of sections) {
      if (!s.grade) continue;
      byId.set(s.grade.id, {
        id: s.grade.id,
        name: locale === 'ar' ? s.grade.nameAr : s.grade.nameEn,
        level: s.grade.level,
      });
    }
    return [...byId.values()].sort((a, b) => a.level - b.level);
  }, [sections, locale]);

  const load = useCallback(async () => {
    try {
      setList(await examSchedulesApi.list());
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed');
    }
  }, []);

  useEffect(() => {
    void (async () => {
      try {
        const [secs, subs] = await Promise.all([sectionsApi.list(), subjectsApi.list()]);
        setSections(secs);
        setSubjects(subs);
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Failed');
      }
    })();
    void load();
  }, [load]);

  const subjectName = (s: Subject) => (locale === 'ar' ? s.nameAr : s.nameEn);
  const gradeName = (s: ExamSchedule) => (locale === 'ar' ? s.grade.nameAr : s.grade.nameEn);
  const fmt = (iso: string) =>
    new Intl.DateTimeFormat(locale === 'ar' ? 'ar-JO-u-nu-latn' : 'en-GB', {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      timeZone: 'UTC',
    }).format(new Date(iso));

  function reset() {
    setEditing(null);
    setForm(EMPTY);
  }

  function change(s: ExamSchedule) {
    setEditing(s.id);
    setForm({
      gradeId: s.gradeId,
      title: s.title,
      rows:
        s.entries.length > 0
          ? s.entries.map((e) => ({
              date: e.date.slice(0, 10),
              subject: e.subject,
              material: e.material,
            }))
          : [EMPTY_ROW],
    });
  }

  async function save(publish: boolean) {
    setError(null);
    setMessage(null);
    if (!form.gradeId || !form.title.trim()) {
      setError(t('exams.gradeAndTitle'));
      return;
    }
    const entries = form.rows
      .map((r) => ({ date: r.date, subject: r.subject.trim(), material: r.material.trim() }))
      .filter((r) => r.date && r.subject && r.material);
    if (publish && entries.length === 0) {
      setError(t('exams.addOne'));
      return;
    }
    setSaving(true);
    try {
      const input = { gradeId: form.gradeId, title: form.title.trim(), entries };
      const saved = editing
        ? await examSchedulesApi.update(editing, input)
        : await examSchedulesApi.create(input);
      if (publish && !saved.publishedAt) await examSchedulesApi.publish(saved.id);
      setMessage(publish ? t('exams.published') : t('exams.saved'));
      reset();
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed');
    } finally {
      setSaving(false);
    }
  }

  function menuFor(s: ExamSchedule): RowMenuItem[] {
    return [
      { label: t('exams.change'), onSelect: () => change(s) },
      ...(s.publishedAt
        ? []
        : [
            {
              label: t('exams.publish'),
              onSelect: () =>
                void (async () => {
                  try {
                    await examSchedulesApi.publish(s.id);
                    setMessage(t('exams.published'));
                    await load();
                  } catch (err) {
                    setError(err instanceof Error ? err.message : 'Failed');
                  }
                })(),
            },
          ]),
      {
        label: t('common.delete'),
        destructive: true,
        onSelect: () =>
          void (async () => {
            if (!(await confirm({ description: t('exams.deleteConfirm') }))) return;
            try {
              await examSchedulesApi.remove(s.id);
              if (editing === s.id) reset();
              await load();
            } catch (err) {
              setError(err instanceof Error ? err.message : 'Failed');
            }
          })(),
      },
    ];
  }

  const setRow = (i: number, row: Partial<Row>) =>
    setForm({ ...form, rows: form.rows.map((r, j) => (j === i ? { ...r, ...row } : r)) });

  return (
    <Shell>
      <div className="w-full space-y-6">
        <PageHeader title={t('nav.examSchedules')} description={t('exams.pageHint')} />
        {message ? <p className="text-sm text-accent-cool">{message}</p> : null}
        {error ? (
          <p className="text-sm text-destructive" role="alert">
            {error}
          </p>
        ) : null}
        <div className="grid items-start gap-5 lg:grid-cols-[1fr_28rem]">
          <section className="min-w-0 space-y-3">
            <h2 className="text-[17px] font-semibold">{t('exams.listTitle')}</h2>
            <Table>
              <THead>
                <TR>
                  <TH>{t('exams.schedule')}</TH>
                  <TH>{t('exams.grade')}</TH>
                  <TH>{t('exams.days')}</TH>
                  <TH>{t('exams.state')}</TH>
                  <TH className="w-12">
                    <span className="sr-only">{t('exams.more')}</span>
                  </TH>
                </TR>
              </THead>
              <TBody>
                {list.map((s) => {
                  const first = s.entries[0];
                  const last = s.entries[s.entries.length - 1];
                  return (
                    <TR key={s.id}>
                      <TD>
                        <span className="block font-medium">{s.title}</span>
                        <span className="block text-xs text-muted-foreground">
                          {t('exams.count').replace('{n}', String(s.entries.length))}
                        </span>
                      </TD>
                      <TD>{gradeName(s)}</TD>
                      <TD>
                        {first && last ? (
                          <span dir="ltr">
                            {fmt(first.date)}
                            {first.id !== last.id ? ` – ${fmt(last.date)}` : ''}
                          </span>
                        ) : (
                          '—'
                        )}
                      </TD>
                      <TD>
                        {s.publishedAt ? (
                          <Badge tone="success">{t('exams.statePublished')}</Badge>
                        ) : (
                          <Badge tone="muted">{t('exams.stateDraft')}</Badge>
                        )}
                      </TD>
                      <TD className="text-end">
                        <RowMenu label={t('exams.more')} items={menuFor(s)} />
                      </TD>
                    </TR>
                  );
                })}
                {list.length === 0 ? (
                  <TR>
                    <TD colSpan={5}>
                      <EmptyState title={t('exams.none')} />
                    </TD>
                  </TR>
                ) : null}
              </TBody>
            </Table>
          </section>
          <aside>
            <section className="school-panel p-5">
              <h3 className="mb-4 text-[17px] font-semibold">
                {editing ? t('exams.changeTitle') : t('exams.newTitle')}
              </h3>
              <div className="space-y-3">
                <Field label={t('exams.grade')}>
                  <Select
                    value={form.gradeId}
                    onChange={(e) => setForm({ ...form, gradeId: e.target.value })}
                  >
                    <option value="">{t('exams.chooseGrade')}</option>
                    {grades.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.name}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label={t('exams.title')}>
                  <Input
                    maxLength={200}
                    placeholder={t('exams.titleHint')}
                    value={form.title}
                    onChange={(e) => setForm({ ...form, title: e.target.value })}
                  />
                </Field>
                {form.rows.map((row, i) => (
                  <div key={i} className="space-y-2 rounded-xl border border-border p-3">
                    <div className="grid grid-cols-2 gap-2">
                      <Field label={t('exams.date')}>
                        <Input
                          type="date"
                          value={row.date}
                          onChange={(e) => setRow(i, { date: e.target.value })}
                        />
                      </Field>
                      <Field label={t('exams.subject')}>
                        <Select
                          value={row.subject}
                          onChange={(e) => setRow(i, { subject: e.target.value })}
                        >
                          <option value="">{t('exams.chooseSubject')}</option>
                          {subjects.map((s) => (
                            <option key={s.id} value={subjectName(s)}>
                              {subjectName(s)}
                            </option>
                          ))}
                          {row.subject && !subjects.some((s) => subjectName(s) === row.subject) ? (
                            <option value={row.subject}>{row.subject}</option>
                          ) : null}
                        </Select>
                      </Field>
                    </div>
                    <Field label={t('exams.material')}>
                      <Textarea
                        className="h-16"
                        maxLength={2000}
                        placeholder={t('exams.materialHint')}
                        value={row.material}
                        onChange={(e) => setRow(i, { material: e.target.value })}
                      />
                    </Field>
                    {form.rows.length > 1 ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() =>
                          setForm({ ...form, rows: form.rows.filter((_, j) => j !== i) })
                        }
                      >
                        {t('exams.remove')}
                      </Button>
                    ) : null}
                  </div>
                ))}
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setForm({ ...form, rows: [...form.rows, EMPTY_ROW] })}
                >
                  {t('exams.addExam')}
                </Button>
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    className="flex-1"
                    disabled={saving}
                    onClick={() => void save(true)}
                  >
                    {editing && list.find((s) => s.id === editing)?.publishedAt
                      ? t('exams.saveChanges')
                      : t('exams.savePublish')}
                  </Button>
                  {!(editing && list.find((s) => s.id === editing)?.publishedAt) ? (
                    <Button
                      type="button"
                      variant="outline"
                      disabled={saving}
                      onClick={() => void save(false)}
                    >
                      {t('exams.saveDraft')}
                    </Button>
                  ) : null}
                  {editing ? (
                    <Button type="button" variant="outline" onClick={reset}>
                      {t('common.cancel')}
                    </Button>
                  ) : null}
                </div>
                <p className="text-xs text-muted-foreground">{t('exams.publishHint')}</p>
              </div>
            </section>
          </aside>
        </div>
      </div>
    </Shell>
  );
}
