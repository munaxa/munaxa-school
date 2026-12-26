'use client';

import { useState } from 'react';
import { academicsApi, type GradeReport } from '@/lib/academics';
import {
  Button,
  Dialog,
  EmptyState,
  EntityPicker,
  Field,
  Table,
  TBody,
  TD,
  Textarea,
  TH,
  THead,
  TR,
  useToast,
} from '@munaxa/ui';
import { useI18n } from '@/components/i18n-provider';
import { loadStudentOptions } from '@/lib/pickers';
import { StatLead } from '@/components/stat-board';

/** One student's grades: the overall average as the big card, each subject with a bar. */
export function GradesTab() {
  const toast = useToast();
  const { t } = useI18n();
  const [studentId, setStudentId] = useState('');
  const [report, setReport] = useState<GradeReport | null>(null);

  async function load(id: string) {
    if (!id) return;
    try {
      setReport(await academicsApi.gradeReport(id));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to load report');
    }
  }

  const marks = report?.subjects.reduce((sum, s) => sum + s.count, 0) ?? 0;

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

      {report ? (
        // The big card fits its text rather than stretching to the table (owner, 21 Dec 2026).
        <div className="grid items-start gap-5 lg:grid-cols-[1fr_2.2fr]">
          <StatLead
            className="h-auto min-h-0 self-start"
            value={`${report.overallPercent}%`}
            label={t('academics.overallAverage')}
            hint={t('academics.fromMarks')
              .replace('{marks}', String(marks))
              .replace('{subjects}', String(report.subjects.length))}
          />
          <Table>
            <THead>
              <TR>
                <TH>{t('academics.subject')}</TH>
                <TH>{t('academics.marks')}</TH>
                <TH>{t('academics.average')}</TH>
              </TR>
            </THead>
            <TBody>
              {report.subjects.map((s) => (
                <TR key={s.subject}>
                  <TD className="font-semibold">{s.subject}</TD>
                  <TD>
                    {s.count}
                    {s.totalMax ? (
                      <span className="text-muted-foreground block text-xs tabular-nums">
                        {t('academics.total')} {s.totalScore} / {s.totalMax}
                      </span>
                    ) : null}
                  </TD>
                  <TD>
                    <span className="flex items-center gap-3">
                      <span className="h-2 w-40 overflow-hidden rounded-full bg-primary/15">
                        <span
                          className="block h-full rounded-full bg-primary-500"
                          style={{ width: `${Math.min(100, Math.max(0, s.averagePercent))}%` }}
                        />
                      </span>
                      <b className="tabular-nums">{s.averagePercent}%</b>
                    </span>
                  </TD>
                </TR>
              ))}
              {report.subjects.length === 0 ? (
                <TR>
                  <TD colSpan={3}>
                    <EmptyState title={t('academics.noGrades')} />
                  </TD>
                </TR>
              ) : null}
            </TBody>
          </Table>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">{t('academics.pickStudent')}</p>
      )}
    </div>
  );
}

// examKind (FIRST_MONTH, SECOND_MONTH, PARTICIPATION, FINAL) and semesterId are for grades with
// exams set up in Settings > Exams; the exam then sets the name and the mark it is out of.
const TEMPLATE = 'studentId,subject,assessment,score,maxScore,semesterId,examKind\n';

/** The grade import, now behind the "Import grades" button at the top of the page. */
export function ImportGradesDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const toast = useToast();
  const { t } = useI18n();
  const [csv, setCsv] = useState(TEMPLATE);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await academicsApi.importGrades(csv);
      toast.success(
        t('academics.importedSummary')
          .replace('{imported}', String(r.imported))
          .replace('{failed}', String(r.failed.length)),
      );
      setCsv(TEMPLATE);
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Import failed');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={t('academics.importGrades')}
      description={t('academics.importHint')}
    >
      <form onSubmit={(e) => void submit(e)} className="space-y-3">
        <Field label={t('academics.importCsv')}>
          <Textarea
            className="h-40 font-mono text-xs"
            dir="ltr"
            value={csv}
            onChange={(e) => setCsv(e.target.value)}
          />
        </Field>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" disabled={busy}>
            {t('academics.importGrades')}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
