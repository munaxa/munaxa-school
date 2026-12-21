'use client';

import { useCallback, useMemo, useState } from 'react';
import { Shell } from '@/components/shell';
import {
  Button,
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
import { attendanceApi } from '@/lib/attendance';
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
  const { t } = useI18n();
  const [sectionId, setSectionId] = useState('');
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [classNumber, setPeriodIndex] = useState(1);
  const [roster, setRoster] = useState<Student[]>([]);
  const [marks, setMarks] = useState<Record<string, Status>>({});
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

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

  async function save() {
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
      toast.success(`Saved ${res.marked} mark(s)`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to save');
    } finally {
      setSaving(false);
    }
  }

  const left = roster.length - marked;

  return (
    <Shell>
      <div className="mx-auto max-w-6xl space-y-6">
        <PageHeader title={t('nav.attendance')} description={t('attendance.pageHint')} />

        <div className="school-bar flex flex-wrap items-end gap-3">
          <Field label={t('attendance.section')} className="min-w-64 flex-1">
            <EntityPicker
              value={sectionId}
              onChange={setSectionId}
              load={loadSectionOptions}
              placeholder={t('attendance.searchSections')}
            />
          </Field>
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
              <Button className="rounded-full" onClick={() => void save()} disabled={saving}>
                {saving ? t('common.saving') : t('attendance.saveAttendance')}
              </Button>
            </div>
            <div aria-hidden className="h-16" />
          </>
        ) : (
          <p className="text-sm text-muted-foreground">{t('attendance.emptyHint')}</p>
        )}
      </div>
    </Shell>
  );
}
