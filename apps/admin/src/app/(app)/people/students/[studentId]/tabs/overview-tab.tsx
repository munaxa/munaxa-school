'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useI18n } from '@/components/i18n-provider';
import { StatCard, StatLead, leadButtonClass } from '@/components/stat-board';
import { humanStatus, shortDate } from '@/components/table-parts';
import {
  Badge,
  Button,
  Checkbox,
  Field,
  Input,
  Select,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
  useToast,
} from '@munaxa/ui';
import { studentsApi, type Student, type EnrollmentHistoryRow } from '@/lib/people';
import { financeApi, type Statement } from '@/lib/finance';
import { busApi, type StudentTransport } from '@/lib/bus';
import { enrollmentExitApi } from '@/lib/enrollment-exit';
import { enrollmentChangeApi } from '@/lib/enrollment-change';
import { sectionsApi, type Section } from '@/lib/structure';
import { useScrollLock } from '@/components/scroll-lock';

/** Money with thousands, e.g. 2,400.000. */
const money = (v: string | number) =>
  Number(v).toLocaleString('en-US', { minimumFractionDigits: 3, maximumFractionDigits: 3 });

/**
 * Overview tab: identity details plus a light, at-a-glance finance + transport snapshot.
 * Fetches only the small summaries it shows (statement totals, transport) — the heavy finance
 * workspace lives in its own lazy tab.
 */
export function OverviewTab({
  student,
  onChanged,
}: {
  student: Student;
  onChanged?: (() => void | Promise<void>) | undefined;
}) {
  const { t, locale } = useI18n();
  const [statement, setStatement] = useState<Statement | null>(null);
  const [transport, setTransport] = useState<StudentTransport | null>(null);
  const [history, setHistory] = useState<EnrollmentHistoryRow[]>([]);
  const [withdrawRow, setWithdrawRow] = useState<EnrollmentHistoryRow | null>(null);
  const [reactivateRow, setReactivateRow] = useState<EnrollmentHistoryRow | null>(null);
  const [changePlacement, setChangePlacement] = useState(false);

  const loadHistory = useCallback(
    () => studentsApi.enrollmentHistory(student.id).then(setHistory),
    [student.id],
  );

  useEffect(() => {
    let active = true;
    financeApi
      .statement(student.id)
      .then((s) => active && setStatement(s))
      .catch(() => undefined);
    busApi
      .studentTransport(student.id)
      .then((tr) => active && setTransport(tr))
      .catch(() => undefined);
    void loadHistory().catch(() => undefined);
    return () => {
      active = false;
    };
  }, [student.id, loadHistory]);

  // The student's CURRENTLY-PARTICIPATING enrollment (active academic year, ACTIVE participation).
  // Only this row can be withdrawn; closed/terminal years are immutable history (Decision 12).
  const currentEnrollment = history.find(
    (r) => r.academicYear?.status === 'ACTIVE' && r.status === 'ACTIVE',
  );
  // A WITHDRAWN enrollment in the active year can be reactivated (reverse of withdraw) — same screen.
  const withdrawnCurrent = history.find(
    (r) => r.academicYear?.status === 'ACTIVE' && r.status === 'WITHDRAWN',
  );

  const tripLabel = transport?.tripRound
    ? transport.tripRound === 1
      ? t('fleet.trip1')
      : transport.tripRound === 2
        ? t('fleet.trip2')
        : t('transport.trip.both')
    : null;

  return (
    <div className="space-y-4">
      {statement ? (
        // The big card is what the family still owes; the cards beside it fit its height.
        <section className="grid gap-4 lg:grid-cols-[1.25fr_2fr]">
          <StatLead
            className="min-h-0"
            value={`${money(statement.totals.outstanding)} JOD`}
            label={t('finance.outstanding')}
            hint={t('studentProfile.ofFees').replace('{total}', money(statement.totals.charged))}
          >
            <Link
              href={{ pathname: '/finance', query: { studentId: student.id } }}
              className={leadButtonClass}
            >
              {t('studentProfile.openInFinance')}
            </Link>
          </StatLead>
          <div className="grid gap-3">
            <StatCard
              label={t('studentProfile.totalFees')}
              value={money(statement.totals.charged)}
            />
            <StatCard label={t('finance.paid')} value={money(statement.totals.paid)} />
            <StatCard label={t('finance.credit')} value={money(statement.totals.creditBalance)} />
          </div>
        </section>
      ) : null}

      <section className="school-panel p-5">
        <h3 className="mb-4 text-[17px] font-semibold">{t('people.details')}</h3>
        {/* Identity only — personal info + identifiers. Academic placement + transport are shown in
            the Current Enrollment panel below (they belong to the Enrollment, never the Student). */}
        <div className="grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-4">
          <Detail label={t('people.nationalId')} value={student.nationalId} />
          <Detail label={t('people.moeNumber')} value={student.moeStudentNumber} />
          <Detail label={t('people.studentNumber')} value={student.studentNumber} />
          <Detail
            label={t('people.gender')}
            value={student.gender ? t(`people.${student.gender.toLowerCase()}`) : null}
          />
          <Detail
            label={t('people.admitted')}
            value={student.enrollmentDate ? shortDate(student.enrollmentDate, locale) : null}
          />
          <Detail label={t('common.status')} value={humanStatus(student.status)} />
        </div>
      </section>

      {/* Current Enrollment — the single place to change grade/placement (never the Student). */}
      {currentEnrollment ? (
        <section className="school-panel p-5">
          <div className="mb-4 flex items-center justify-between gap-2">
            <h3 className="text-[17px] font-semibold">{t('studentProfile.currentEnrollment')}</h3>
            <Button variant="outline" size="sm" onClick={() => setChangePlacement(true)}>
              {t('studentProfile.changePlacement')}
            </Button>
          </div>
          <div className="grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-4">
            <Detail
              label={t('studentProfile.academicYear')}
              value={currentEnrollment.academicYear?.name ?? null}
            />
            <Detail label={t('structure.grade')} value={currentEnrollment.grade?.nameEn ?? null} />
            <Detail
              label={t('structure.section')}
              value={currentEnrollment.section?.name ?? null}
            />
            <Detail label={t('common.status')} value={humanStatus(currentEnrollment.status)} />
            <Detail
              label={t('fleet.route')}
              value={
                transport?.routeName
                  ? tripLabel
                    ? `${transport.routeName} · ${tripLabel}`
                    : transport.routeName
                  : null
              }
            />
            <Detail
              label={t('fleet.busNumber')}
              value={transport?.busNumber ?? transport?.busPlate ?? null}
            />
          </div>
        </section>
      ) : null}

      <section className="space-y-3">
        <h3 className="text-[17px] font-semibold">{t('studentProfile.enrollmentHistory')}</h3>
        {history.length === 0 ? (
          <p className="school-panel p-5 text-sm text-muted-foreground">
            {t('studentProfile.noEnrollments')}
          </p>
        ) : (
          <Table>
            <THead>
              <TR>
                <TH>{t('studentProfile.academicYear')}</TH>
                <TH>{t('structure.grade')}</TH>
                <TH>{t('studentProfile.since')}</TH>
                <TH>{t('common.status')}</TH>
                <TH>
                  <span className="sr-only">{t('table.actions')}</span>
                </TH>
              </TR>
            </THead>
            <TBody>
              {history.map((row) => (
                <TR key={row.id}>
                  <TD className="font-medium">{row.academicYear?.name ?? '—'}</TD>
                  <TD>
                    {[row.grade?.nameEn, row.section?.name].filter(Boolean).join(' · ') || '—'}
                  </TD>
                  <TD>
                    {shortDate(
                      row.graduationDate ?? row.withdrawalDate ?? row.admissionDate ?? null,
                      locale,
                    )}
                    {row.reason ? (
                      <span className="text-muted-foreground"> · {row.reason}</span>
                    ) : null}
                  </TD>
                  <TD>
                    <Badge tone={statusTone(row.status)}>{humanStatus(row.status)}</Badge>
                  </TD>
                  <TD className="text-end">
                    {currentEnrollment && row.id === currentEnrollment.id ? (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setWithdrawRow(row)}
                        className="text-destructive"
                      >
                        {t('studentProfile.withdraw')}
                      </Button>
                    ) : null}
                    {withdrawnCurrent && row.id === withdrawnCurrent.id ? (
                      <Button size="sm" onClick={() => setReactivateRow(row)}>
                        {t('studentProfile.reactivate')}
                      </Button>
                    ) : null}
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </section>

      {withdrawRow ? (
        <WithdrawDialog
          row={withdrawRow}
          onClose={() => setWithdrawRow(null)}
          onDone={async () => {
            setWithdrawRow(null);
            await loadHistory().catch(() => undefined);
            await onChanged?.();
          }}
        />
      ) : null}

      {reactivateRow ? (
        <ReactivateDialog
          row={reactivateRow}
          onClose={() => setReactivateRow(null)}
          onDone={async () => {
            setReactivateRow(null);
            await loadHistory().catch(() => undefined);
            await onChanged?.();
          }}
        />
      ) : null}

      {changePlacement && currentEnrollment ? (
        <PlacementDialog
          enrollment={currentEnrollment}
          onClose={() => setChangePlacement(false)}
          onDone={async () => {
            setChangePlacement(false);
            await loadHistory().catch(() => undefined);
            await onChanged?.();
          }}
        />
      ) : null}
    </div>
  );
}

/**
 * Reason-first placement change (Decision — the system asks WHY before deciding HOW). Grade Correction
 * and Administrative Transfer edit the current Enrollment (never the Student); Promotion and Repeat are
 * Year-End Processing operations that create a NEW enrollment, so they are redirected, not performed
 * here. PR 1 makes no ledger change — a grade change only WARNS that fees should be reviewed in Finance.
 */
type PlacementReason = 'CORRECTION' | 'TRANSFER' | 'PROMOTION' | 'REPEAT';

function PlacementDialog({
  enrollment,
  onClose,
  onDone,
}: {
  enrollment: EnrollmentHistoryRow;
  onClose: () => void;
  onDone: () => void | Promise<void>;
}) {
  const { t } = useI18n();
  const toast = useToast();
  const [reason, setReason] = useState<PlacementReason | null>(null);
  const [sections, setSections] = useState<Section[]>([]);
  const [gradeId, setGradeId] = useState(enrollment.grade?.id ?? '');
  const [sectionId, setSectionId] = useState('');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  // PR 2 — after a grade correction that may affect fees, the admin sees the impact and explicitly
  // chooses Keep Existing Fees or Recalculate Fees. Recalculation NEVER runs automatically.
  const [feeStep, setFeeStep] = useState<Awaited<
    ReturnType<typeof enrollmentChangeApi.feeComparison>
  > | null>(null);
  const [phase, setPhase] = useState<'review' | 'confirm'>('review');

  useEffect(() => {
    sectionsApi
      .list()
      .then(setSections)
      .catch(() => undefined);
  }, []);

  const grades = [
    ...new Map(
      sections
        .filter((s) => s.grade)
        .map((s) => [
          s.grade!.id,
          { id: s.grade!.id, name: s.grade!.nameEn, level: s.grade!.level },
        ]),
    ).values(),
  ].sort((a, b) => a.level - b.level);

  // Correction: sections of the CHOSEN grade. Transfer: sections of the CURRENT grade only.
  const sectionOptions = sections.filter((s) =>
    reason === 'TRANSFER' ? s.grade?.id === enrollment.grade?.id : s.grade?.id === gradeId,
  );

  async function submit() {
    setSaving(true);
    try {
      if (reason === 'TRANSFER') {
        if (!sectionId) {
          toast.error(t('studentProfile.pickSection'));
          return;
        }
        await enrollmentChangeApi.transfer(enrollment.id, {
          sectionId,
          ...(note.trim() ? { reason: note.trim() } : {}),
        });
        toast.success(t('studentProfile.placementUpdated'));
        await onDone();
      } else if (reason === 'CORRECTION') {
        if (!gradeId) {
          toast.error(t('studentProfile.pickGrade'));
          return;
        }
        const res = await enrollmentChangeApi.correctGrade(enrollment.id, {
          gradeId,
          ...(sectionId ? { sectionId } : {}),
          ...(note.trim() ? { reason: note.trim() } : {}),
        });
        if (res.feesMayChange) {
          // Grade corrected; now show the financial impact and let the admin decide (no auto re-price).
          setFeeStep(await enrollmentChangeApi.feeComparison(enrollment.id));
        } else {
          toast.success(t('studentProfile.placementUpdated'));
          await onDone();
        }
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Change failed');
    } finally {
      setSaving(false);
    }
  }

  async function keepFees() {
    toast.success(t('studentProfile.placementUpdated'));
    await onDone();
  }

  async function recalcFees() {
    setSaving(true);
    try {
      await enrollmentChangeApi.recalculateFees(enrollment.id);
      toast.success(t('studentProfile.feesRecalculated'));
      await onDone();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Recalculate failed');
    } finally {
      setSaving(false);
    }
  }

  const redirect = reason === 'PROMOTION' || reason === 'REPEAT';

  useScrollLock();
  return (
    <div className="fixed inset-0 z-[1200] flex items-start justify-center overflow-y-auto overscroll-contain p-4">
      <div className="absolute inset-0 bg-foreground/40" onClick={onClose} aria-hidden="true" />
      <div
        className="relative my-8 w-full max-w-md rounded-xl border border-border bg-card p-5 shadow-card"
        role="dialog"
        aria-modal="true"
      >
        <h2 className="font-display text-lg font-semibold">
          {t('studentProfile.changePlacement')}
        </h2>
        {feeStep && phase === 'review' ? (
          // PR 2, Step 3 — REVIEW FINANCIAL IMPACT. A business-decision screen. Nothing has changed yet;
          // the grade correction is applied, but the ledger is untouched until the admin confirms.
          <div className="mt-3 space-y-3">
            <p className="text-sm text-muted-foreground">
              {t('studentProfile.reviewFinancialImpact')}
              {feeStep.previousGradeName && feeStep.newGradeName ? (
                <span className="font-medium text-foreground">
                  {' '}
                  {feeStep.previousGradeName} → {feeStep.newGradeName}
                </span>
              ) : null}
            </p>
            <div className="space-y-1 rounded-lg border border-border p-3 text-sm">
              <ImpactRow
                label={t('studentProfile.currentTuition')}
                value={feeStep.currentTuition}
              />
              <ImpactRow label={t('studentProfile.newTuition')} value={feeStep.newTuition} />
              <div className="flex justify-between border-t border-border pt-1 font-medium">
                <span>{t('studentProfile.difference')}</span>
                <span
                  className={`font-mono ${Number(feeStep.difference) > 0 ? 'text-accent-warm' : Number(feeStep.difference) < 0 ? 'text-accent-cool' : ''}`}
                >
                  {Number(feeStep.difference) > 0 ? '+' : ''}
                  {feeStep.difference}
                </span>
              </div>
              <ImpactRow
                label={t('studentProfile.registrationFee')}
                value={t('studentProfile.unchanged')}
                muted
              />
              <ImpactRow
                label={t('studentProfile.chargesUnchanged')}
                value={String(feeStep.chargesUnchanged)}
                muted
              />
              <ImpactRow
                label={t('studentProfile.chargesReplaced')}
                value={String(feeStep.unpaidChargesToReplace)}
                muted
              />
            </div>
            <p className="text-xs text-muted-foreground">{t('studentProfile.recalcNote')}</p>
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => void keepFees()}
                disabled={saving}
              >
                {t('studentProfile.keepFees')}
              </Button>
              <Button type="button" onClick={() => setPhase('confirm')} disabled={saving}>
                {t('studentProfile.reviewNewFees')}
              </Button>
            </div>
          </div>
        ) : feeStep && phase === 'confirm' ? (
          // PR 2, Step 4 — CONFIRMATION. Exactly what will happen before any ledger write.
          <div className="mt-3 space-y-3">
            <p className="text-sm font-medium">{t('studentProfile.confirmNewFees')}</p>
            <div className="space-y-1 rounded-lg border border-border p-3 text-sm">
              <ImpactRow
                label={t('studentProfile.currentTuition')}
                value={feeStep.currentTuition}
              />
              <ImpactRow label={t('studentProfile.newTuition')} value={feeStep.newTuition} />
              <ImpactRow
                label={t('studentProfile.registrationFee')}
                value={t('studentProfile.unchanged')}
                muted
              />
              <ImpactRow
                label={t('studentProfile.paidChargesAffected')}
                value={String(feeStep.paidChargesAffected)}
                muted
              />
              <ImpactRow
                label={t('studentProfile.unpaidChargesReplaced')}
                value={String(feeStep.unpaidChargesToReplace)}
                muted
              />
              {Number(feeStep.creditAmount) > 0 ? (
                <ImpactRow label={t('finance.credit')} value={feeStep.creditAmount} />
              ) : null}
              {Number(feeStep.additionalAmount) > 0 ? (
                <ImpactRow
                  label={t('studentProfile.additionalAmount')}
                  value={feeStep.additionalAmount}
                />
              ) : null}
              <div className="flex justify-between border-t border-border pt-1 font-medium">
                <span>{t('studentProfile.newTotal')}</span>
                <span className="font-mono">{feeStep.newTotal}</span>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setPhase('review')}
                disabled={saving}
              >
                {t('common.cancel')}
              </Button>
              <Button type="button" onClick={() => void recalcFees()} disabled={saving}>
                {saving ? t('common.saving') : t('studentProfile.applyNewFees')}
              </Button>
            </div>
          </div>
        ) : (
          <>
            <p className="mt-1 text-sm text-muted-foreground">
              {t('studentProfile.changeReasonAsk')}
            </p>

            {/* Step 1 — WHY. */}
            <div className="mt-3 grid gap-2">
              {(['CORRECTION', 'TRANSFER', 'PROMOTION', 'REPEAT'] as PlacementReason[]).map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => {
                    setReason(r);
                    setSectionId('');
                    setGradeId(enrollment.grade?.id ?? '');
                  }}
                  className={`rounded-lg border px-3 py-2 text-start text-sm ${
                    reason === r
                      ? 'border-primary-strong bg-primary/5'
                      : 'border-border hover:bg-accent'
                  }`}
                >
                  <div className="font-medium">{t(`studentProfile.reason_${r}`)}</div>
                  <div className="text-xs text-muted-foreground">
                    {t(`studentProfile.reasonHint_${r}`)}
                  </div>
                </button>
              ))}
            </div>

            {/* Step 2 — HOW. */}
            {reason === 'CORRECTION' || reason === 'TRANSFER' ? (
              <div className="mt-4 space-y-3">
                {reason === 'CORRECTION' ? (
                  <Field label={t('structure.grade')}>
                    <Select
                      value={gradeId}
                      onChange={(e) => {
                        setGradeId(e.target.value);
                        setSectionId('');
                      }}
                    >
                      <option value="">—</option>
                      {grades.map((g) => (
                        <option key={g.id} value={g.id}>
                          {g.name}
                        </option>
                      ))}
                    </Select>
                  </Field>
                ) : null}
                <Field
                  label={`${t('structure.section')}${reason === 'CORRECTION' ? ` (${t('common.optional')})` : ''}`}
                >
                  <Select value={sectionId} onChange={(e) => setSectionId(e.target.value)}>
                    <option value="">—</option>
                    {sectionOptions.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label={t('studentProfile.withdrawReason')}>
                  <Input value={note} onChange={(e) => setNote(e.target.value)} />
                </Field>
                {reason === 'CORRECTION' && gradeId && gradeId !== enrollment.grade?.id ? (
                  <p className="rounded-md border border-warning/40 bg-warning/5 px-3 py-2 text-xs text-warning">
                    {t('studentProfile.gradeChangeFeeWarning')}
                  </p>
                ) : null}
              </div>
            ) : null}

            {redirect ? (
              <p className="mt-4 rounded-md border border-border bg-background/50 px-3 py-2 text-sm text-muted-foreground">
                {t('studentProfile.yearEndRedirect')}
              </p>
            ) : null}

            <div className="mt-5 flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={onClose} disabled={saving}>
                {t('common.cancel')}
              </Button>
              {reason === 'CORRECTION' || reason === 'TRANSFER' ? (
                <Button type="button" onClick={() => void submit()} disabled={saving}>
                  {saving ? t('common.saving') : t('common.saveChanges')}
                </Button>
              ) : null}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

/**
 * Withdraw the student's current enrollment via the enrollment-exit endpoint (Decision 11): an
 * academic event (→ WITHDRAWN) plus a financial settlement. Nothing is deleted; the registration fee
 * and unpaid non-registration charges are settled per the two toggles.
 */
function WithdrawDialog({
  row,
  onClose,
  onDone,
}: {
  row: EnrollmentHistoryRow;
  onClose: () => void;
  onDone: () => void | Promise<void>;
}) {
  const { t } = useI18n();
  const toast = useToast();
  const [reason, setReason] = useState('');
  const [keepRegistrationFee, setKeepRegistrationFee] = useState(true);
  const [cancelUnpaidCharges, setCancelUnpaidCharges] = useState(true);
  const [saving, setSaving] = useState(false);

  async function submit() {
    setSaving(true);
    try {
      await enrollmentExitApi.withdraw(row.id, {
        ...(reason.trim() ? { reason: reason.trim() } : {}),
        cancelUnpaidCharges,
        keepRegistrationFee,
      });
      toast.success(t('studentProfile.withdrawn'));
      await onDone();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Withdraw failed');
    } finally {
      setSaving(false);
    }
  }

  useScrollLock();
  return (
    <div className="fixed inset-0 z-[1200] flex items-start justify-center overflow-y-auto overscroll-contain p-4">
      <div className="absolute inset-0 bg-foreground/40" onClick={onClose} aria-hidden="true" />
      <div
        className="relative my-8 w-full max-w-md rounded-xl border border-border bg-card p-5 shadow-card"
        role="dialog"
        aria-modal="true"
      >
        <h2 className="font-display text-lg font-semibold">{t('studentProfile.withdrawTitle')}</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          {row.academicYear?.name ?? ''}
          {row.grade ? ` · ${row.grade.nameEn}` : ''}
        </p>
        <p className="mt-2 text-sm text-muted-foreground">
          {t('studentProfile.withdrawDescription')}
        </p>

        <div className="mt-4 space-y-3">
          <Field label={t('studentProfile.withdrawReason')}>
            <Input value={reason} onChange={(e) => setReason(e.target.value)} />
          </Field>
          <Checkbox
            label={t('studentProfile.keepRegistrationFee')}
            checked={keepRegistrationFee}
            onChange={(e) => setKeepRegistrationFee(e.target.checked)}
          />
          <Checkbox
            label={t('studentProfile.cancelUnpaidCharges')}
            checked={cancelUnpaidCharges}
            onChange={(e) => setCancelUnpaidCharges(e.target.checked)}
          />
        </div>

        <div className="mt-5 flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose} disabled={saving}>
            {t('common.cancel')}
          </Button>
          <Button type="button" onClick={() => void submit()} disabled={saving}>
            {saving ? t('common.saving') : t('studentProfile.withdrawConfirm')}
          </Button>
        </div>
      </div>
    </div>
  );
}

/**
 * Reactivate a withdrawn enrollment (reverse of withdraw) via the enrollment-exit endpoint: the
 * enrollment returns to ACTIVE for the same year and the charges the withdrawal cancelled are
 * re-opened (paid amounts kept). Nothing is created — the same enrollment/ledger rows are re-instated.
 */
function ReactivateDialog({
  row,
  onClose,
  onDone,
}: {
  row: EnrollmentHistoryRow;
  onClose: () => void;
  onDone: () => void | Promise<void>;
}) {
  const { t } = useI18n();
  const toast = useToast();
  const [reason, setReason] = useState('');
  const [reopenCharges, setReopenCharges] = useState(true);
  const [saving, setSaving] = useState(false);

  async function submit() {
    setSaving(true);
    try {
      await enrollmentExitApi.reactivate(row.id, {
        ...(reason.trim() ? { reason: reason.trim() } : {}),
        reopenCharges,
      });
      toast.success(t('studentProfile.reactivated'));
      await onDone();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Reactivate failed');
    } finally {
      setSaving(false);
    }
  }

  useScrollLock();
  return (
    <div className="fixed inset-0 z-[1200] flex items-start justify-center overflow-y-auto overscroll-contain p-4">
      <div className="absolute inset-0 bg-foreground/40" onClick={onClose} aria-hidden="true" />
      <div
        className="relative my-8 w-full max-w-md rounded-xl border border-border bg-card p-5 shadow-card"
        role="dialog"
        aria-modal="true"
      >
        <h2 className="font-display text-lg font-semibold">
          {t('studentProfile.reactivateTitle')}
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          {row.academicYear?.name ?? ''}
          {row.grade ? ` · ${row.grade.nameEn}` : ''}
        </p>
        <p className="mt-2 text-sm text-muted-foreground">
          {t('studentProfile.reactivateDescription')}
        </p>

        <div className="mt-4 space-y-3">
          <Field label={t('studentProfile.withdrawReason')}>
            <Input value={reason} onChange={(e) => setReason(e.target.value)} />
          </Field>
          <Checkbox
            label={t('studentProfile.reopenCharges')}
            checked={reopenCharges}
            onChange={(e) => setReopenCharges(e.target.checked)}
          />
        </div>

        <div className="mt-5 flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose} disabled={saving}>
            {t('common.cancel')}
          </Button>
          <Button type="button" onClick={() => void submit()} disabled={saving}>
            {saving ? t('common.saving') : t('studentProfile.reactivateConfirm')}
          </Button>
        </div>
      </div>
    </div>
  );
}

/** Badge tone for a participation status (Active green, terminal-negative warm, else muted). */
function statusTone(status: string): 'success' | 'warning' | 'danger' | 'muted' {
  switch (status) {
    case 'ACTIVE':
      return 'success';
    case 'GRADUATED':
    case 'PROMOTED':
    case 'COMPLETED':
      return 'muted';
    case 'WITHDRAWN':
    case 'CANCELLED':
      return 'danger';
    default:
      return 'muted';
  }
}

/** One before/after row in the fee-impact + confirmation screens (PR 2). */
function ImpactRow({ label, value, muted }: { label: string; value: string; muted?: boolean }) {
  return (
    <div className={`flex justify-between ${muted ? 'text-xs text-muted-foreground' : ''}`}>
      <span className={muted ? '' : 'text-muted-foreground'}>{label}</span>
      <span className="font-mono">{value}</span>
    </div>
  );
}

function Detail({ label, value }: { label: string; value?: string | null | undefined }) {
  return (
    <div>
      <div className="text-[13px] text-muted-foreground">{label}</div>
      <div className="mt-0.5 text-[15px] font-semibold">{value || '—'}</div>
    </div>
  );
}
