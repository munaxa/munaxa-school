'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Shell } from '@/components/shell';
import {
  Button,
  Dialog,
  EntityPicker,
  Field,
  PageHeader,
  Select,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
  cn,
  useToast,
} from '@munaxa/ui';
import { StatBoard, StatCard, StatLead, leadButtonClass } from '@/components/stat-board';
import { PersonCell, initialsOf } from '@/components/table-parts';
import { useI18n } from '@/components/i18n-provider';
import { loadSectionOptions } from '@/lib/pickers';
import { ClassCards } from '@/components/class-cards';
import { sectionsApi, type Section } from '@/lib/structure';
import { attendanceApi, type HeldAbsenceAlert } from '@/lib/attendance';
import { studentsApi, fullNameEn, fullNameAr, type Student } from '@/lib/people';
import { DateValue } from '@/components/calendar/calendar';

type Status = 'PRESENT' | 'ABSENT' | 'LATE' | 'EXCUSED';
const STATUSES: Status[] = ['PRESENT', 'LATE', 'ABSENT', 'EXCUSED'];
/** A chosen status is a soft pill in its own colour; the others stay plain (owner mockup, 21 Dec). */
const TONE: Record<Status, string> = {
  PRESENT: 'border-success/30 bg-success/15 text-success-strong',
  LATE: 'border-warning/30 bg-warning/15 text-warning-strong',
  ABSENT: 'border-destructive/30 bg-destructive/15 text-destructive-strong',
  EXCUSED: 'border-primary/30 bg-primary/15 text-primary-strong',
};
const LABEL_KEY: Record<Status, string> = {
  PRESENT: 'attendance.present',
  LATE: 'attendance.late',
  ABSENT: 'attendance.absent',
  EXCUSED: 'attendance.excused',
};
const PERIODS = [1, 2, 3, 4, 5, 6, 7, 8];

export default function AttendancePage() {
  const toast = useToast();
  const { t, locale } = useI18n();
  const [sectionId, setSectionId] = useState('');
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [classNumber, setPeriodIndex] = useState(1);
  const [roster, setRoster] = useState<Student[]>([]);
  const [marks, setMarks] = useState<Record<string, Status>>({});
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  /** Marks loaded from the server, to tell which absences are new in this save. */
  const [savedMarks, setSavedMarks] = useState<Record<string, Status>>({});
  /** Names of the students newly marked absent, while the office confirms them. */
  const [confirming, setConfirming] = useState<string[] | null>(null);
  const [held, setHeld] = useState<HeldAbsenceAlert[]>([]);
  const [answering, setAnswering] = useState<string | null>(null);
  const [sections, setSections] = useState<Section[] | null>(null);

  useEffect(() => {
    sectionsApi
      .list()
      .then(setSections)
      .catch(() => setSections([]));
  }, []);

  /** A new class clears the list shown for the last one. */
  function pickSection(id: string) {
    setSectionId(id);
    setRoster([]);
    setMarks({});
    setSavedMarks({});
  }

  const loadHeld = useCallback(async () => {
    try {
      setHeld(await attendanceApi.heldAlerts());
    } catch {
      // Not allowed to answer held alerts (or offline): show nothing.
      setHeld([]);
    }
  }, []);

  useEffect(() => {
    void loadHeld();
  }, [loadHeld]);

  async function answerHeld(alert: HeldAbsenceAlert, action: 'send' | 'dismiss') {
    setAnswering(alert.id);
    try {
      await attendanceApi.resolveHeld(alert.id, action);
      toast.success(t(action === 'send' ? 'attendance.heldSent' : 'attendance.heldDismissed'));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed');
    } finally {
      setAnswering(null);
      void loadHeld();
    }
  }

  const load = useCallback(async () => {
    if (!sectionId) return;
    setLoading(true);
    try {
      const [students, existing] = await Promise.all([
        studentsApi.bySection(sectionId),
        attendanceApi.list(sectionId, date, classNumber),
      ]);
      setRoster(students);
      const m: Record<string, Status> = {};
      for (const r of existing) m[r.studentId] = r.status;
      setMarks(m);
      setSavedMarks(m);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to load roster');
    } finally {
      setLoading(false);
    }
  }, [sectionId, date, classNumber, toast]);

  const counts = useMemo(() => {
    const c: Record<Status, number> = { PRESENT: 0, LATE: 0, ABSENT: 0, EXCUSED: 0 };
    for (const s of roster) {
      const st = marks[s.id];
      if (st) c[st] += 1;
    }
    return c;
  }, [roster, marks]);
  const marked = counts.PRESENT + counts.LATE + counts.ABSENT + counts.EXCUSED;

  function setAll(status: Status) {
    setMarks(Object.fromEntries(roster.map((s) => [s.id, status])));
  }

  /** Save, after the office checks the names of students newly marked absent. */
  function requestSave() {
    const newlyAbsent = roster
      .filter((s) => marks[s.id] === 'ABSENT' && savedMarks[s.id] !== 'ABSENT')
      .map((s) => (locale === 'ar' ? fullNameAr(s) : fullNameEn(s)));
    if (newlyAbsent.length > 0) setConfirming(newlyAbsent);
    else void save();
  }

  async function save() {
    setConfirming(null);
    const records = roster
      .filter((s) => marks[s.id])
      .map((s) => ({ studentId: s.id, status: marks[s.id]! }));
    if (records.length === 0) {
      toast.error('Nothing to save');
      return;
    }
    setSaving(true);
    try {
      const res = await attendanceApi.mark(sectionId, date, classNumber, records);
      setSavedMarks(Object.fromEntries(records.map((r) => [r.studentId, r.status])));
      toast.success(
        (res.alertsWaiting ?? 0) > 0 ? t('attendance.savedWaiting') : `Saved ${res.marked} mark(s)`,
      );
      if ((res.parentsToldAtSchool ?? 0) > 0) {
        toast.success(
          t('attendance.savedAtSchool').replace('{n}', String(res.parentsToldAtSchool)),
        );
      }
      void loadHeld();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to save');
    } finally {
      setSaving(false);
    }
  }

  const left = roster.length - marked;

  return (
    <Shell>
      <div className="w-full space-y-6">
        <PageHeader title={t('nav.attendance')} description={t('attendance.pageHint')} />

        {held.length > 0 ? (
          <section
            aria-labelledby="held-title"
            className="rounded-2xl border border-destructive/30 bg-destructive/5 p-5"
          >
            <h2 id="held-title" className="text-base font-semibold text-destructive-strong">
              {t('attendance.heldTitle')}
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">{t('attendance.heldHint')}</p>
            <ul className="mt-4 divide-y divide-border rounded-xl border border-border bg-card">
              {held.map((a) => (
                <li key={a.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                  <div className="min-w-48 flex-1">
                    <div className="font-semibold">{locale === 'ar' ? a.nameAr : a.nameEn}</div>
                    <div className="text-sm text-muted-foreground">
                      {locale === 'ar' ? a.classAr : a.classEn}
                      {a.classNumber > 0
                        ? ` · ${t('attendance.heldPeriod').replace('{n}', String(a.classNumber))}`
                        : ''}
                    </div>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={answering === a.id}
                    onClick={() => void answerHeld(a, 'dismiss')}
                  >
                    {t('attendance.heldDismiss')}
                  </Button>
                  <Button
                    size="sm"
                    variant="destructive"
                    disabled={answering === a.id}
                    onClick={() => void answerHeld(a, 'send')}
                  >
                    {t('attendance.heldSend')}
                  </Button>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {/* Classes as cards, a row per grade (owner, 28 Dec 2026), instead of a search list.
            If the classes can't be listed for this role, the old search box stays. */}
        <section className="school-panel space-y-3 p-5">
          <h2 className="text-lg font-semibold">{t('attendance.section')}</h2>
          {sections === null ? null : sections.length > 0 ? (
            <ClassCards
              sections={sections}
              value={sectionId}
              onChange={pickSection}
              label={t('attendance.section')}
            />
          ) : (
            <EntityPicker
              value={sectionId}
              onChange={pickSection}
              load={loadSectionOptions}
              placeholder={t('attendance.searchSections')}
            />
          )}
        </section>

        <div className="school-bar flex flex-wrap items-end gap-3">
          <Field label={t('attendance.date')}>
            <DateValue value={date} onChange={(value) => setDate(value)} />
          </Field>
          <Field label={t('attendance.period')}>
            <Select
              value={String(classNumber)}
              onChange={(e) => setPeriodIndex(Number(e.target.value))}
            >
              {PERIODS.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </Select>
          </Field>
          <Button onClick={() => void load()} disabled={!sectionId || loading}>
            {loading ? t('common.loading') : t('attendance.loadRoster')}
          </Button>
        </div>

        {roster.length > 0 ? (
          <>
            <StatBoard
              lead={
                <StatLead
                  value={
                    <>
                      {marked}
                      <span className="text-2xl opacity-80"> / {roster.length}</span>
                    </>
                  }
                  label={t('attendance.studentsMarked')}
                  hint={
                    left > 0
                      ? t('attendance.stillToMark').replace('{n}', String(left))
                      : t('attendance.allMarked')
                  }
                >
                  <button
                    type="button"
                    className={leadButtonClass}
                    onClick={() => setAll('PRESENT')}
                  >
                    {t('attendance.markAllPresent')}
                  </button>
                </StatLead>
              }
            >
              {STATUSES.map((st) => (
                <StatCard key={st} label={t(LABEL_KEY[st])} value={counts[st]} />
              ))}
            </StatBoard>

            <Table>
              <THead>
                <TR>
                  <TH>{t('attendance.student')}</TH>
                  <TH className="text-end">{t('common.status')}</TH>
                </TR>
              </THead>
              <TBody>
                {roster.map((s) => (
                  <TR key={s.id}>
                    <TD>
                      <PersonCell
                        initials={initialsOf(s.firstNameEn, s.lastNameEn)}
                        name={fullNameEn(s)}
                        sub={fullNameAr(s)}
                        subDir="rtl"
                      />
                    </TD>
                    <TD className="text-end">
                      <span
                        role="radiogroup"
                        aria-label={fullNameEn(s)}
                        className="inline-flex flex-wrap justify-end gap-1.5"
                      >
                        {STATUSES.map((st) => {
                          const active = marks[s.id] === st;
                          return (
                            <button
                              key={st}
                              type="button"
                              role="radio"
                              aria-checked={active}
                              onClick={() => setMarks((m) => ({ ...m, [s.id]: st }))}
                              className={cn(
                                'min-h-8 rounded-full border px-3 text-xs font-semibold transition-colors',
                                active
                                  ? TONE[st]
                                  : 'border-border bg-card text-muted-foreground hover:text-foreground',
                              )}
                            >
                              {t(LABEL_KEY[st])}
                            </button>
                          );
                        })}
                      </span>
                    </TD>
                  </TR>
                ))}
              </TBody>
            </Table>

            <div className="school-savebar flex items-center gap-4 border border-border bg-card py-2 ps-5 pe-2">
              <span className="text-sm text-muted-foreground">
                {left > 0
                  ? t('attendance.notMarkedYet').replace('{n}', String(left))
                  : t('attendance.allMarked')}
              </span>
              <Button className="rounded-full" onClick={requestSave} disabled={saving}>
                {saving ? t('common.saving') : t('attendance.saveAttendance')}
              </Button>
            </div>
            <div aria-hidden className="h-16" />
          </>
        ) : (
          <p className="text-sm text-muted-foreground">{t('attendance.emptyHint')}</p>
        )}
      </div>
      {confirming ? (
        <Dialog
          open
          onClose={() => setConfirming(null)}
          title={t('attendance.confirmAbsentTitle').replace('{n}', String(confirming.length))}
          className="max-w-sm"
          footer={
            <div className="flex w-full justify-end gap-2">
              <Button variant="outline" size="sm" onClick={() => setConfirming(null)}>
                {t('attendance.confirmAbsentBack')}
              </Button>
              <Button variant="destructive" size="sm" onClick={() => void save()} autoFocus>
                {t('attendance.confirmAbsentYes')}
              </Button>
            </div>
          }
        >
          <ul className="space-y-1 text-sm font-semibold">
            {confirming.map((name, i) => (
              <li key={`${name}-${i}`}>{name}</li>
            ))}
          </ul>
          <p className="mt-3 text-sm text-muted-foreground">
            {t(
              date === new Date().toISOString().slice(0, 10)
                ? 'attendance.confirmAbsentToday'
                : 'attendance.confirmAbsentOtherDay',
            )}
          </p>
        </Dialog>
      ) : null}
    </Shell>
  );
}
