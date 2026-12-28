'use client';

import type { Route } from 'next';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Shell } from '@/components/shell';
import {
  Badge,
  Button,
  Dialog,
  EmptyState,
  EntityPicker,
  Field,
  Input,
  PageHeader,
  Select,
  Spinner,
  TBody,
  TD,
  TH,
  THead,
  TR,
  Table,
  useToast,
} from '@munaxa/ui';
import { useI18n } from '@/components/i18n-provider';
import { useConfirm } from '@/components/confirm';
import { StatBoard, StatCard, StatLead } from '@/components/stat-board';
import { PersonCell, RowEnd, RowMenu, initialsOf, shortDate } from '@/components/table-parts';
import { loadStudentOptions } from '@/lib/pickers';
import { cardsApi, type CardStatus, type CardType, type StudentCard } from '@/lib/cards';
import { studentsApi, fullNameAr, fullNameEn, type Student } from '@/lib/people';
import { humanStatus } from '@/lib/table-format';

const STATUS_TONE: Record<CardStatus, 'success' | 'warning' | 'danger' | 'muted'> = {
  ACTIVE: 'success',
  SUSPENDED: 'warning',
  STOLEN: 'danger',
  LOST: 'danger',
  REVOKED: 'muted',
};
const STATUSES: CardStatus[] = ['ACTIVE', 'SUSPENDED', 'STOLEN', 'LOST', 'REVOKED'];
const EMPTY_FORM = { studentId: '', cardUid: '', type: 'NFC' as CardType, label: '' };

/**
 * Student cards (owner, 28 Dec 2026): every card in the school in one table from the start, a
 * student or status only filters it, and a new card is issued from a pop-up. Same look as the
 * other pages: the big card for active cards, light cards for the rest.
 */
export default function StudentCardsPage() {
  const toast = useToast();
  const { t, locale } = useI18n();
  const confirm = useConfirm();
  const [cards, setCards] = useState<StudentCard[] | null>(null);
  const [students, setStudents] = useState<Map<string, Student>>(new Map());
  const [studentFilter, setStudentFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState<CardStatus | ''>('');
  const [issuing, setIssuing] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setCards(await cardsApi.list());
    } catch (e) {
      setCards([]);
      toast.error(e instanceof Error ? e.message : 'Failed to load');
    }
  }, [toast]);

  useEffect(() => {
    void load();
    // Names for the table; a role that cannot list students still sees the cards.
    studentsApi
      .list()
      .then((list) => setStudents(new Map(list.map((s) => [s.id, s]))))
      .catch(() => undefined);
  }, [load]);

  async function run(fn: () => Promise<unknown>, ok: string) {
    try {
      await fn();
      toast.success(ok);
      await load();
      return true;
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Action failed');
      return false;
    }
  }

  async function issue(e: React.FormEvent) {
    e.preventDefault();
    if (!form.studentId || !form.cardUid.trim()) return;
    setBusy(true);
    const ok = await run(
      () =>
        cardsApi.issue({
          studentId: form.studentId,
          cardUid: form.cardUid.trim(),
          type: form.type,
          ...(form.label.trim() ? { label: form.label.trim() } : {}),
        }),
      t('cards.issued'),
    );
    setBusy(false);
    if (ok) {
      setIssuing(false);
      setForm(EMPTY_FORM);
    }
  }

  const all = cards ?? [];
  const count = (...st: CardStatus[]) => all.filter((c) => st.includes(c.status)).length;
  const shown = useMemo(
    () =>
      (cards ?? []).filter(
        (c) =>
          (!studentFilter || c.studentId === studentFilter) &&
          (!statusFilter || c.status === statusFilter),
      ),
    [cards, studentFilter, statusFilter],
  );

  const nameOf = (c: StudentCard) => {
    const s = students.get(c.studentId);
    if (!s) return { en: '—', ar: '', initials: '?' };
    return {
      en: fullNameEn(s),
      ar: fullNameAr(s),
      initials: initialsOf(s.firstNameEn, s.lastNameEn),
    };
  };

  return (
    <Shell>
      <div className="w-full space-y-6">
        <PageHeader
          title={t('cards.title')}
          description={t('cards.subtitle')}
          actions={
            <Button
              onClick={() => {
                setForm({ ...EMPTY_FORM, studentId: studentFilter });
                setIssuing(true);
              }}
            >
              {t('cards.issueCard')}
            </Button>
          }
        />

        <StatBoard
          lead={
            <StatLead
              value={count('ACTIVE')}
              label={t('cards.activeLead')}
              hint={t('cards.activeHint')}
            />
          }
        >
          <StatCard label={humanStatus('SUSPENDED')} value={count('SUSPENDED')} />
          <StatCard
            label={t('cards.lostOrStolen')}
            value={count('LOST', 'STOLEN')}
            {...(count('LOST', 'STOLEN') > 0 ? { tone: 'danger' as const } : {})}
          />
          <StatCard label={humanStatus('REVOKED')} value={count('REVOKED')} />
          <StatCard label={t('cards.allCards')} value={all.length} />
        </StatBoard>

        <div className="flex flex-wrap items-end gap-3">
          <Field label={t('finance.student')} className="min-w-64 flex-1">
            <EntityPicker
              value={studentFilter}
              onChange={setStudentFilter}
              load={loadStudentOptions}
              placeholder={t('cards.filterStudent')}
            />
          </Field>
          <Field label={t('common.status')} className="w-44">
            <Select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as CardStatus | '')}
            >
              <option value="">{t('common.all')}</option>
              {STATUSES.map((s) => (
                <option key={s} value={s}>
                  {humanStatus(s)}
                </option>
              ))}
            </Select>
          </Field>
          {studentFilter || statusFilter ? (
            <Button
              variant="ghost"
              onClick={() => {
                setStudentFilter('');
                setStatusFilter('');
              }}
            >
              {t('common.dismiss')}
            </Button>
          ) : null}
        </div>

        <div className="school-panel p-3">
          {cards === null ? (
            <div className="flex justify-center py-10">
              <Spinner />
            </div>
          ) : (
            <Table>
              <THead>
                <TR>
                  <TH>{t('table.student')}</TH>
                  <TH>{t('cards.cardUid')}</TH>
                  <TH>{t('common.type')}</TH>
                  <TH>{t('common.label')}</TH>
                  <TH>{t('cards.issuedOn')}</TH>
                  <TH>{t('common.status')}</TH>
                  <TH className="w-56" aria-label={t('common.actions')} />
                </TR>
              </THead>
              <TBody>
                {shown.map((c) => {
                  const name = nameOf(c);
                  return (
                    <TR key={c.id}>
                      <TD>
                        <PersonCell
                          initials={name.initials}
                          name={name.en}
                          sub={name.ar}
                          subDir="rtl"
                          href={`/people/students/${c.studentId}` as Route}
                        />
                      </TD>
                      <TD>
                        <span className="school-tag" dir="ltr">
                          {c.cardUid}
                        </span>
                      </TD>
                      <TD>{c.type}</TD>
                      <TD className="text-muted-foreground">{c.label ?? '—'}</TD>
                      <TD className="whitespace-nowrap">{shortDate(c.issuedAt, locale)}</TD>
                      <TD>
                        <Badge tone={STATUS_TONE[c.status]}>{humanStatus(c.status)}</Badge>
                      </TD>
                      <TD>
                        <RowEnd>
                          <Select
                            className="w-36"
                            aria-label={t('cards.changeStatus')}
                            value={c.status}
                            onChange={(e) =>
                              void run(
                                () =>
                                  cardsApi.update(c.id, { status: e.target.value as CardStatus }),
                                t('cards.updated'),
                              )
                            }
                          >
                            {STATUSES.map((s) => (
                              <option key={s} value={s}>
                                {humanStatus(s)}
                              </option>
                            ))}
                          </Select>
                          <RowMenu
                            label={t('common.actions')}
                            items={[
                              {
                                label: t('common.delete'),
                                destructive: true,
                                onSelect: () =>
                                  void confirm().then((ok) => {
                                    if (ok)
                                      void run(() => cardsApi.remove(c.id), t('cards.deleted'));
                                  }),
                              },
                            ]}
                          />
                        </RowEnd>
                      </TD>
                    </TR>
                  );
                })}
                {shown.length === 0 ? (
                  <TR>
                    <TD colSpan={7}>
                      <EmptyState title={t('cards.noCards')} />
                    </TD>
                  </TR>
                ) : null}
              </TBody>
            </Table>
          )}
        </div>
      </div>

      <Dialog
        open={issuing}
        onClose={() => setIssuing(false)}
        title={t('cards.issueCard')}
        className="max-w-xl"
      >
        <form onSubmit={(e) => void issue(e)} className="space-y-3 pb-4">
          <Field label={t('finance.student')}>
            <EntityPicker
              value={form.studentId}
              onChange={(v) => setForm({ ...form, studentId: v })}
              load={loadStudentOptions}
              placeholder={t('finance.searchStudent')}
            />
          </Field>
          <Field label={t('cards.cardUid')}>
            <Input
              dir="ltr"
              placeholder="04:A2:39:B1:5C:80"
              value={form.cardUid}
              onChange={(e) => setForm({ ...form, cardUid: e.target.value })}
              required
            />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label={t('common.type')}>
              <Select
                value={form.type}
                onChange={(e) => setForm({ ...form, type: e.target.value as CardType })}
              >
                <option value="NFC">NFC</option>
                <option value="RFID">RFID</option>
              </Select>
            </Field>
            <Field label={t('common.label')}>
              <Input
                placeholder={t('cards.labelPlaceholder')}
                value={form.label}
                onChange={(e) => setForm({ ...form, label: e.target.value })}
              />
            </Field>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setIssuing(false)}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" disabled={busy || !form.studentId || !form.cardUid.trim()}>
              {t('cards.issueCard')}
            </Button>
          </div>
        </form>
      </Dialog>
    </Shell>
  );
}
