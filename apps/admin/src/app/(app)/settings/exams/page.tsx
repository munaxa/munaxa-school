'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Field,
  Input,
  Select,
  Spinner,
  Switch,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
  useToast,
} from '@munaxa/ui';
import { Shell, usePrincipal } from '@/components/shell';
import { useI18n } from '@/components/i18n-provider';
import { SaveBar } from '@/components/setting-card';
import { PageTitle } from '@/components/side-form';
import { campusesApi, schoolsApi, type Campus } from '@/lib/structure';
import {
  EXAM_KINDS,
  EXAM_LABEL_KEY,
  examsApi,
  type ExamKind,
  type ExamSetting,
  type GradeExamSetup,
} from '@/lib/exams';

/**
 * Exams (owner, 26 Dec 2026). For each grade the school turns each exam on or off (first month,
 * second month, participation marks, final) and sets the mark it is out of. Both semesters follow
 * the same choice. Teachers then pick from these when they enter marks, and parents and students
 * see only these.
 */
export default function ExamsPage() {
  const toast = useToast();
  const principal = usePrincipal();
  const { t, locale } = useI18n();
  const canManage = principal.permissions.includes('grade:manage') || principal.isPlatform;

  const [campuses, setCampuses] = useState<(Campus & { schoolName: string })[]>([]);
  const [campusId, setCampusId] = useState('');
  const [grades, setGrades] = useState<GradeExamSetup[]>([]);
  const [saved, setSaved] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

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
      const got = await examsApi.list(campusId);
      setGrades(got.grades);
      setSaved(JSON.stringify(got.grades));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to load');
    }
  }, [campusId, toast]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const dirty = useMemo(() => JSON.stringify(grades) !== saved, [grades, saved]);
  const invalid = grades.some((g) =>
    g.exams.some((e) => e.enabled && !(e.maxMark >= 1 && e.maxMark <= 1000)),
  );

  function change(gradeId: string, kind: ExamKind, patch: Partial<ExamSetting>) {
    setGrades((cur) =>
      cur.map((g) =>
        g.id === gradeId
          ? { ...g, exams: g.exams.map((e) => (e.kind === kind ? { ...e, ...patch } : e)) }
          : g,
      ),
    );
  }

  function turnOnForAll(kind: ExamKind) {
    setGrades((cur) =>
      cur.map((g) => ({
        ...g,
        exams: g.exams.map((e) => (e.kind === kind ? { ...e, enabled: true } : e)),
      })),
    );
  }

  async function save() {
    setBusy(true);
    try {
      // Each grade the school has looked at is saved, so it counts as set up from now on.
      await examsApi.save(grades.map((g) => ({ gradeId: g.id, exams: g.exams })));
      await reload();
      toast.success(t('common.saved'));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to save');
    } finally {
      setBusy(false);
    }
  }

  const gradeName = (g: GradeExamSetup) => (locale === 'ar' ? g.nameAr || g.nameEn : g.nameEn);
  const total = (g: GradeExamSetup) =>
    g.exams.reduce((sum, e) => sum + (e.enabled ? Number(e.maxMark) || 0 : 0), 0);

  if (loading) {
    return (
      <Shell>
        <Spinner />
      </Shell>
    );
  }

  return (
    <Shell>
      <div className="w-full space-y-6 pb-20">
        <PageTitle title={t('examSetup.title')} subtitle={t('examSetup.subtitle')} />
        {canManage && grades.length ? (
          <SaveBar
            dirty={dirty}
            busy={busy}
            disabled={invalid}
            onSave={() => void save()}
            onCancel={() => setGrades(JSON.parse(saved) as typeof grades)}
          />
        ) : null}

        {campuses.length > 1 ? (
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

        {grades.length === 0 ? (
          <div className="school-panel p-6">
            <p className="text-muted-foreground text-sm">{t('examSetup.noGrades')}</p>
          </div>
        ) : (
          <div className="school-panel overflow-x-auto p-2">
            <Table>
              <THead>
                <TR>
                  <TH>{t('examSetup.grade')}</TH>
                  {EXAM_KINDS.map((kind) => (
                    <TH key={kind} className="text-center">
                      <div className="flex flex-col items-center gap-1">
                        <span>{t(EXAM_LABEL_KEY[kind])}</span>
                        {canManage ? (
                          <button
                            type="button"
                            className="text-primary text-xs font-semibold hover:underline"
                            onClick={() => turnOnForAll(kind)}
                          >
                            {t('examSetup.turnOnForAll')}
                          </button>
                        ) : null}
                      </div>
                    </TH>
                  ))}
                  <TH className="text-center">{t('examSetup.semesterTotal')}</TH>
                </TR>
              </THead>
              <TBody>
                {grades.map((g) => (
                  <TR key={g.id}>
                    <TD className="font-semibold">
                      {gradeName(g)}
                      {!g.setUp ? (
                        <span className="text-muted-foreground block text-xs font-normal">
                          {t('examSetup.notSetUp')}
                        </span>
                      ) : null}
                    </TD>
                    {g.exams.map((e) => {
                      const label = `${gradeName(g)} · ${t(EXAM_LABEL_KEY[e.kind])}`;
                      return (
                        <TD key={e.kind}>
                          <div className="flex items-center justify-center gap-3">
                            <Switch
                              checked={e.enabled}
                              disabled={!canManage || busy}
                              aria-label={label}
                              onCheckedChange={(next) => change(g.id, e.kind, { enabled: next })}
                            />
                            <label className="text-muted-foreground flex items-center gap-1.5 text-xs whitespace-nowrap">
                              {t('examSetup.outOf')}
                              <Input
                                type="number"
                                inputMode="decimal"
                                min={1}
                                max={1000}
                                step="any"
                                className="h-8 w-16 text-center tabular-nums"
                                aria-label={`${label} · ${t('examSetup.outOf')}`}
                                disabled={!canManage || busy || !e.enabled}
                                value={Number.isFinite(e.maxMark) ? String(e.maxMark) : ''}
                                onChange={(ev) =>
                                  change(g.id, e.kind, { maxMark: Number(ev.target.value) })
                                }
                              />
                            </label>
                          </div>
                        </TD>
                      );
                    })}
                    <TD className="text-center font-semibold tabular-nums">{total(g)}</TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          </div>
        )}
        <p className="text-muted-foreground text-sm">{t('examSetup.note')}</p>
      </div>
    </Shell>
  );
}
