'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Shell } from '@/components/shell';
import { useI18n } from '@/components/i18n-provider';
import { useConfirm } from '@/components/confirm';
import { RowMenu, type RowMenuItem } from '@/components/table-parts';
import { classDaysApi, type ClassDay } from '@/lib/class-news';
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
  subject: string;
  text: string;
}

interface Form {
  gradeId: string;
  sectionIds: string[];
  rows: Row[];
  note: string;
}

const EMPTY_ROW: Row = { subject: '', text: '' };

function todayIso(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/**
 * The daily summary (owner, 26 Dec 2026): what schools send on WhatsApp at the end of the day. The
 * office writes, for a grade or chosen classes, what each subject studied, with a note to parents,
 * and sends it once. Students and parents of those classes read it in their apps with one alert;
 * a change after sending shows there without a second alert.
 */
export default function ClassDaysPage() {
  const { t, locale } = useI18n();
  const confirm = useConfirm();
  const [date, setDate] = useState(todayIso);
  const [sections, setSections] = useState<Section[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [list, setList] = useState<ClassDay[]>([]);
  const [form, setForm] = useState<Form>({
    gradeId: '',
    sectionIds: [],
    rows: [EMPTY_ROW],
    note: '',
  });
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

  const classesOf = useCallback(
    (gradeId: string) =>
      sections.filter((s) => s.gradeId === gradeId).sort((a, b) => a.name.localeCompare(b.name)),
    [sections],
  );

  const load = useCallback(async () => {
    try {
      setList(await classDaysApi.list(date));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed');
    }
  }, [date]);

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
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const subjectName = (s: Subject) => (locale === 'ar' ? s.nameAr : s.nameEn);
  const className = (d: ClassDay) =>
    `${locale === 'ar' ? d.section.grade.nameAr : d.section.grade.nameEn} ${d.section.name}`;

  function pickGrade(gradeId: string) {
    setForm({ ...form, gradeId, sectionIds: classesOf(gradeId).map((s) => s.id) });
  }

  function reset() {
    setEditing(null);
    setForm({ gradeId: '', sectionIds: [], rows: [EMPTY_ROW], note: '' });
  }

  function change(d: ClassDay) {
    setEditing(d.id);
    setForm({
      gradeId: d.section.grade.id,
      sectionIds: [d.sectionId],
      rows:
        d.entries.length > 0
          ? d.entries.map((e) => ({ subject: e.subject, text: e.text }))
          : [EMPTY_ROW],
      note: d.noteToParents ?? '',
    });
  }

  async function save(send: boolean) {
    setError(null);
    setMessage(null);
    if (form.sectionIds.length === 0) {
      setError(t('classDays.chooseClasses'));
      return;
    }
    const entries = form.rows
      .map((r) => ({ subject: r.subject.trim(), text: r.text.trim() }))
      .filter((r) => r.subject && r.text);
    if (send && entries.length === 0 && !form.note.trim()) {
      setError(t('classDays.writeOne'));
      return;
    }
    setSaving(true);
    try {
      const saved = await classDaysApi.save({
        date,
        sectionIds: form.sectionIds,
        entries,
        ...(form.note.trim() ? { noteToParents: form.note.trim() } : {}),
        send,
      });
      setMessage(
        (send ? t('classDays.sent') : t('classDays.saved')).replace(
          '{count}',
          String(saved.length),
        ),
      );
      reset();
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed');
    } finally {
      setSaving(false);
    }
  }

  function menuFor(d: ClassDay): RowMenuItem[] {
    return [
      { label: t('classDays.change'), onSelect: () => change(d) },
      {
        label: t('common.delete'),
        destructive: true,
        onSelect: () =>
          void (async () => {
            if (!(await confirm({ description: t('classDays.deleteConfirm') }))) return;
            try {
              await classDaysApi.remove(d.id);
              if (editing === d.id) reset();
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
        <PageHeader title={t('nav.classDays')} description={t('classDays.pageHint')} />
        {message ? <p className="text-sm text-accent-cool">{message}</p> : null}
        {error ? (
          <p className="text-sm text-destructive" role="alert">
            {error}
          </p>
        ) : null}
        <div className="grid items-start gap-5 lg:grid-cols-[1fr_26rem]">
          <section className="min-w-0 space-y-3">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <h2 className="text-[17px] font-semibold">{t('classDays.forDay')}</h2>
              <Field label={t('classDays.date')}>
                <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
              </Field>
            </div>
            <Table>
              <THead>
                <TR>
                  <TH>{t('classDays.class')}</TH>
                  <TH>{t('classDays.subjects')}</TH>
                  <TH>{t('classDays.state')}</TH>
                  <TH className="w-12">
                    <span className="sr-only">{t('classDays.more')}</span>
                  </TH>
                </TR>
              </THead>
              <TBody>
                {list.map((d) => (
                  <TR key={d.id}>
                    <TD>
                      <span className="block font-medium">{className(d)}</span>
                    </TD>
                    <TD>
                      <span className="block text-sm">
                        {d.entries.map((e) => e.subject).join(' · ') || '—'}
                      </span>
                      {d.noteToParents ? (
                        <span className="block text-xs text-muted-foreground">
                          {t('classDays.hasNote')}
                        </span>
                      ) : null}
                    </TD>
                    <TD>
                      {d.sentAt ? (
                        <Badge tone="success">{t('classDays.stateSent')}</Badge>
                      ) : (
                        <Badge tone="muted">{t('classDays.stateNotSent')}</Badge>
                      )}
                    </TD>
                    <TD className="text-end">
                      <RowMenu label={t('classDays.more')} items={menuFor(d)} />
                    </TD>
                  </TR>
                ))}
                {list.length === 0 ? (
                  <TR>
                    <TD colSpan={4}>
                      <EmptyState title={t('classDays.none')} />
                    </TD>
                  </TR>
                ) : null}
              </TBody>
            </Table>
          </section>
          <aside>
            <section className="school-panel p-5">
              <h3 className="mb-4 text-[17px] font-semibold">
                {editing ? t('classDays.changeTitle') : t('classDays.newTitle')}
              </h3>
              <div className="space-y-3">
                <Field label={t('classDays.grade')}>
                  <Select
                    value={form.gradeId}
                    disabled={editing !== null}
                    onChange={(e) => pickGrade(e.target.value)}
                  >
                    <option value="">{t('classDays.chooseGrade')}</option>
                    {grades.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.name}
                      </option>
                    ))}
                  </Select>
                </Field>
                {form.gradeId ? (
                  <fieldset className="space-y-1">
                    <legend className="mb-1 text-sm font-medium">{t('classDays.classes')}</legend>
                    <div className="flex flex-wrap gap-3">
                      {classesOf(form.gradeId).map((s) => (
                        <label key={s.id} className="flex items-center gap-2 text-sm">
                          <input
                            type="checkbox"
                            disabled={editing !== null}
                            checked={form.sectionIds.includes(s.id)}
                            onChange={(e) =>
                              setForm({
                                ...form,
                                sectionIds: e.target.checked
                                  ? [...form.sectionIds, s.id]
                                  : form.sectionIds.filter((id) => id !== s.id),
                              })
                            }
                          />
                          {s.name}
                        </label>
                      ))}
                    </div>
                  </fieldset>
                ) : null}
                {form.rows.map((row, i) => (
                  <div key={i} className="space-y-2 rounded-xl border border-border p-3">
                    <div className="flex items-end gap-2">
                      <Field label={t('classDays.subject')}>
                        <Select
                          value={row.subject}
                          onChange={(e) => setRow(i, { subject: e.target.value })}
                        >
                          <option value="">{t('classDays.chooseSubject')}</option>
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
                      {form.rows.length > 1 ? (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() =>
                            setForm({ ...form, rows: form.rows.filter((_, j) => j !== i) })
                          }
                        >
                          {t('classDays.remove')}
                        </Button>
                      ) : null}
                    </div>
                    <Field label={t('classDays.studied')}>
                      <Textarea
                        className="h-20"
                        maxLength={2000}
                        placeholder={t('classDays.studiedHint')}
                        value={row.text}
                        onChange={(e) => setRow(i, { text: e.target.value })}
                      />
                    </Field>
                  </div>
                ))}
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setForm({ ...form, rows: [...form.rows, EMPTY_ROW] })}
                >
                  {t('classDays.addSubject')}
                </Button>
                <Field label={t('classDays.note')}>
                  <Textarea
                    className="h-20"
                    maxLength={4000}
                    value={form.note}
                    onChange={(e) => setForm({ ...form, note: e.target.value })}
                  />
                </Field>
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    className="flex-1"
                    disabled={saving}
                    onClick={() => void save(true)}
                  >
                    {t('classDays.saveSend')}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={saving}
                    onClick={() => void save(false)}
                  >
                    {t('classDays.saveOnly')}
                  </Button>
                  {editing ? (
                    <Button type="button" variant="outline" onClick={reset}>
                      {t('common.cancel')}
                    </Button>
                  ) : null}
                </div>
                <p className="text-xs text-muted-foreground">{t('classDays.sendHint')}</p>
              </div>
            </section>
          </aside>
        </div>
      </div>
    </Shell>
  );
}
