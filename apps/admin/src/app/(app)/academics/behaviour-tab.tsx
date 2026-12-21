'use client';

import { useState } from 'react';
import {
  academicsApi,
  BEHAVIOR_TYPES,
  type BehaviorLog,
  type BehaviorType,
  type CreateBehaviorInput,
} from '@/lib/academics';
import {
  Badge,
  Button,
  EmptyState,
  EntityPicker,
  Field,
  Input,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
  cn,
  useToast,
} from '@munaxa/ui';
import { useI18n } from '@/components/i18n-provider';
import { useConfirm } from '@/components/confirm';
import { loadStudentOptions } from '@/lib/pickers';
import { DateValue } from '@/components/calendar/calendar';
import { StatCard, StatLead } from '@/components/stat-board';
import { RowMenu } from '@/components/table-parts';
import { shortDate } from '@/lib/table-format';

const TONE: Record<BehaviorType, 'success' | 'danger' | 'muted'> = {
  POSITIVE: 'success',
  NEGATIVE: 'danger',
  NEUTRAL: 'muted',
};
const TYPE_KEY: Record<BehaviorType, string> = {
  POSITIVE: 'academics.merit',
  NEGATIVE: 'academics.demerit',
  NEUTRAL: 'academics.neutral',
};
const CHOSEN: Record<BehaviorType, string> = {
  POSITIVE: 'border-success/30 bg-success/15 text-success-strong',
  NEGATIVE: 'border-destructive/30 bg-destructive/15 text-destructive-strong',
  NEUTRAL: 'border-primary/30 bg-primary/15 text-primary-strong',
};
const EMPTY = { type: 'POSITIVE' as BehaviorType, category: '', title: '', points: '0', date: '' };

function BehaviourForm({
  studentId,
  onAdded,
}: {
  studentId: string;
  onAdded: () => Promise<void>;
}) {
  const toast = useToast();
  const { t } = useI18n();
  const [form, setForm] = useState(EMPTY);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    try {
      const payload: CreateBehaviorInput = {
        studentId,
        type: form.type,
        title: form.title,
        points: Number(form.points) || 0,
        date: form.date,
      };
      if (form.category) payload.category = form.category;
      await academicsApi.createBehavior(payload);
      setForm(EMPTY);
      toast.success(t('academics.noteAdded'));
      await onAdded();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to log behavior');
    }
  }

  return (
    <form onSubmit={(e) => void submit(e)} className="school-panel space-y-4 p-5">
      <h2 className="text-base font-semibold">{t('academics.addNote')}</h2>
      <Field label={t('academics.type')}>
        <span role="radiogroup" className="flex flex-wrap gap-1.5">
          {BEHAVIOR_TYPES.map((bt) => (
            <button
              key={bt}
              type="button"
              role="radio"
              aria-checked={form.type === bt}
              onClick={() => setForm({ ...form, type: bt })}
              className={cn(
                'min-h-8 rounded-full border px-3 text-xs font-semibold',
                form.type === bt ? CHOSEN[bt] : 'border-border bg-card text-muted-foreground',
              )}
            >
              {t(TYPE_KEY[bt])}
            </button>
          ))}
        </span>
      </Field>
      <Field label={t('academics.whatHappened')}>
        <Input
          value={form.title}
          onChange={(e) => setForm({ ...form, title: e.target.value })}
          required
        />
      </Field>
      <Field label={t('academics.categoryOptional')}>
        <Input
          value={form.category}
          onChange={(e) => setForm({ ...form, category: e.target.value })}
        />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label={t('academics.points')}>
          <Input
            type="number"
            min={-100}
            max={100}
            value={form.points}
            onChange={(e) => setForm({ ...form, points: e.target.value })}
          />
        </Field>
        <Field label={t('academics.date')}>
          <DateValue
            value={form.date}
            onChange={(value) => setForm({ ...form, date: value })}
            required
          />
        </Field>
      </div>
      <Button type="submit" className="w-full" disabled={!studentId}>
        {t('academics.addNote')}
      </Button>
    </form>
  );
}

/** One student's behaviour notes: points as the big card, merits and demerits beside it. */
export function BehaviourTab() {
  const toast = useToast();
  const confirm = useConfirm();
  const { t, locale } = useI18n();
  const [studentId, setStudentId] = useState('');
  const [list, setList] = useState<BehaviorLog[] | null>(null);

  async function load(id = studentId) {
    if (!id) return;
    try {
      setList(await academicsApi.behaviorByStudent(id));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to load behavior');
    }
  }

  async function remove(id: string) {
    if (!(await confirm())) return;
    try {
      await academicsApi.removeBehavior(id);
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Delete failed');
    }
  }

  const rows = list ?? [];
  const points = rows.reduce((sum, b) => sum + b.points, 0);
  const count = (type: BehaviorType) => rows.filter((b) => b.type === type).length;

  return (
    <div className="space-y-5">
      <div className="school-bar">
        <Field label={t('academics.student')}>
          <EntityPicker
            value={studentId}
            onChange={(id) => {
              setStudentId(id);
              void load(id);
            }}
            load={loadStudentOptions}
            placeholder={t('academics.searchStudents')}
          />
        </Field>
      </div>

      {list ? (
        // The big card and the two cards stacked beside it share one height (owner, 21 Dec 2026).
        <section className="grid gap-4 lg:grid-cols-[1.25fr_2fr]">
          <StatLead
            className="min-h-0"
            value={points > 0 ? `+${points}` : String(points)}
            label={t('academics.behaviourPoints')}
            hint={t('academics.fromNotes').replace('{n}', String(rows.length))}
          />
          <div className="grid gap-4">
            <StatCard label={t('academics.merits')} value={count('POSITIVE')} />
            <StatCard label={t('academics.demerits')} value={count('NEGATIVE')} />
          </div>
        </section>
      ) : null}

      <div className="grid items-start gap-5 lg:grid-cols-[1fr_20rem]">
        <Table>
          <THead>
            <TR>
              <TH>{t('academics.date')}</TH>
              <TH>{t('academics.type')}</TH>
              <TH>{t('academics.whatHappened')}</TH>
              <TH className="text-end">{t('academics.points')}</TH>
              <TH>
                <span className="sr-only">{t('table.more')}</span>
              </TH>
            </TR>
          </THead>
          <TBody>
            {rows.map((b) => (
              <TR key={b.id}>
                <TD className="whitespace-nowrap">{shortDate(b.date.slice(0, 10), locale)}</TD>
                <TD>
                  <Badge tone={TONE[b.type]}>{t(TYPE_KEY[b.type])}</Badge>
                </TD>
                <TD className="font-medium">
                  <bdi>{b.title}</bdi>
                  {b.category ? (
                    <span className="text-muted-foreground"> · {b.category}</span>
                  ) : null}
                </TD>
                <TD
                  className={cn(
                    'text-end font-bold tabular-nums',
                    b.points > 0
                      ? 'text-success-strong'
                      : b.points < 0
                        ? 'text-destructive-strong'
                        : '',
                  )}
                >
                  {b.points > 0 ? `+${b.points}` : b.points}
                </TD>
                <TD className="text-end">
                  <RowMenu
                    label={t('table.more')}
                    items={[
                      {
                        label: t('common.delete'),
                        onSelect: () => void remove(b.id),
                        destructive: true,
                      },
                    ]}
                  />
                </TD>
              </TR>
            ))}
            {rows.length === 0 ? (
              <TR>
                <TD colSpan={5}>
                  <EmptyState
                    title={list === null ? t('academics.pickStudent') : t('academics.noBehavior')}
                  />
                </TD>
              </TR>
            ) : null}
          </TBody>
        </Table>
        <BehaviourForm studentId={studentId} onAdded={() => load()} />
      </div>
    </div>
  );
}
