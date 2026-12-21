'use client';

import { useState } from 'react';
import { academicsApi, type Homework } from '@/lib/academics';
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
  useToast,
} from '@munaxa/ui';
import { useI18n } from '@/components/i18n-provider';
import { useConfirm } from '@/components/confirm';
import { loadSectionOptions } from '@/lib/pickers';
import { DateValue } from '@/components/calendar/calendar';
import { RowMenu } from '@/components/table-parts';
import { shortDate } from '@/lib/table-format';

const EMPTY = { subject: '', title: '', dueDate: '' };

/** Whole days from today to a due date (negative once it has passed). */
function daysUntil(due: string): number {
  const today = new Date();
  const start = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  const [y, m, d] = due.slice(0, 10).split('-').map(Number);
  return Math.round((Date.UTC(y ?? 0, (m ?? 1) - 1, d ?? 1) - start) / 86_400_000);
}

function DueWhen({ due }: { due: string }) {
  const { t } = useI18n();
  const days = daysUntil(due);
  if (days < 0) return <Badge tone="muted">{t('academics.pastDue')}</Badge>;
  if (days === 0) return <Badge tone="warning">{t('academics.dueToday')}</Badge>;
  if (days === 1) return <Badge tone="warning">{t('academics.dueTomorrow')}</Badge>;
  return (
    <Badge tone={days <= 3 ? 'success' : 'default'}>
      {t('academics.dueInDays').replace('{n}', String(days))}
    </Badge>
  );
}

/** One class's homework, with the add form (or the change form) beside it. */
export function HomeworkTab() {
  const toast = useToast();
  const confirm = useConfirm();
  const { t, locale } = useI18n();
  const [sectionId, setSectionId] = useState('');
  const [list, setList] = useState<Homework[] | null>(null);
  const [form, setForm] = useState(EMPTY);
  const [editing, setEditing] = useState<Homework | null>(null);

  async function load(id = sectionId) {
    if (!id) return;
    try {
      setList(await academicsApi.homeworkBySection(id));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to load homework');
    }
  }

  function startChange(h: Homework) {
    setEditing(h);
    setForm({ subject: h.subject, title: h.title, dueDate: h.dueDate.slice(0, 10) });
  }

  function stopChange() {
    setEditing(null);
    setForm(EMPTY);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    try {
      if (editing) {
        await academicsApi.updateHomework(editing.id, form);
        toast.success(t('academics.homeworkChanged'));
      } else {
        await academicsApi.createHomework({ sectionId, ...form });
        toast.success(t('academics.homeworkAdded'));
      }
      stopChange();
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to save homework');
    }
  }

  async function remove(h: Homework) {
    if (!(await confirm())) return;
    try {
      await academicsApi.removeHomework(h.id);
      if (editing?.id === h.id) stopChange();
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Delete failed');
    }
  }

  return (
    <div className="space-y-5">
      <div className="school-bar">
        <Field label={t('academics.section')}>
          <EntityPicker
            value={sectionId}
            onChange={(id) => {
              setSectionId(id);
              stopChange();
              void load(id);
            }}
            load={loadSectionOptions}
            placeholder={t('academics.searchSections')}
          />
        </Field>
      </div>

      <div className="grid items-start gap-5 lg:grid-cols-[1fr_20rem]">
        <Table>
          <THead>
            <TR>
              <TH>{t('academics.subject')}</TH>
              <TH>{t('academics.homework')}</TH>
              <TH>{t('academics.due')}</TH>
              <TH>
                <span className="sr-only">{t('table.more')}</span>
              </TH>
            </TR>
          </THead>
          <TBody>
            {(list ?? []).map((h) => (
              <TR key={h.id}>
                <TD>
                  <Badge tone="default">{h.subject}</Badge>
                </TD>
                <TD className="font-medium">
                  <bdi>{h.title}</bdi>
                </TD>
                <TD className="whitespace-nowrap">
                  <span className="me-3">{shortDate(h.dueDate.slice(0, 10), locale)}</span>
                  <DueWhen due={h.dueDate} />
                </TD>
                <TD className="text-end">
                  <RowMenu
                    label={t('table.more')}
                    items={[
                      { label: t('academics.change'), onSelect: () => startChange(h) },
                      {
                        label: t('common.delete'),
                        onSelect: () => void remove(h),
                        destructive: true,
                      },
                    ]}
                  />
                </TD>
              </TR>
            ))}
            {(list ?? []).length === 0 ? (
              <TR>
                <TD colSpan={4}>
                  <EmptyState
                    title={list === null ? t('academics.pickClass') : t('academics.noHomework')}
                  />
                </TD>
              </TR>
            ) : null}
          </TBody>
        </Table>

        <form onSubmit={(e) => void submit(e)} className="school-panel space-y-4 p-5">
          <h2 className="text-base font-semibold">
            {editing ? t('academics.changeHomework') : t('academics.addHomework')}
          </h2>
          <Field label={t('academics.subject')}>
            <Input
              value={form.subject}
              onChange={(e) => setForm({ ...form, subject: e.target.value })}
              required
            />
          </Field>
          <Field label={t('academics.title')}>
            <Input
              value={form.title}
              placeholder={t('academics.titleExample')}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              required
            />
          </Field>
          <Field label={t('academics.dueDate')}>
            <DateValue
              value={form.dueDate}
              onChange={(value) => setForm({ ...form, dueDate: value })}
              required
            />
          </Field>
          <div className="flex gap-2">
            <Button type="submit" className="flex-1" disabled={!sectionId}>
              {editing ? t('common.saveChanges') : t('academics.addHomework')}
            </Button>
            {editing ? (
              <Button type="button" variant="outline" onClick={stopChange}>
                {t('common.cancel')}
              </Button>
            ) : null}
          </div>
          <p className="text-xs text-muted-foreground">{t('academics.homeworkSeenBy')}</p>
        </form>
      </div>
    </div>
  );
}
