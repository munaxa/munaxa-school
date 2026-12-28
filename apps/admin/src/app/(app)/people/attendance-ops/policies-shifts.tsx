'use client';

import { useEffect, useState } from 'react';
import { useI18n } from '@/components/i18n-provider';
import { humanStatus } from '@/components/table-parts';
import { Badge, Spinner, TBody, TD, TH, THead, TR, Table, useToast } from '@munaxa/ui';
import { attendanceOpsApi, type AttendancePolicy, type Shift } from '@/lib/attendance-ops';

/**
 * Staff attendance policies (grace, absent after) and shifts (expected hours, break). Setup, so
 * it lives in HR > HR settings (owner, 28 Dec 2026), not on the daily Staff attendance tab.
 */
export function PoliciesAndShifts() {
  const { t } = useI18n();
  const toast = useToast();
  const [policies, setPolicies] = useState<AttendancePolicy[]>([]);
  const [shifts, setShifts] = useState<Shift[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    Promise.all([attendanceOpsApi.listPolicies(), attendanceOpsApi.listShifts()])
      .then(([p, s]) => {
        setPolicies(p);
        setShifts(s);
      })
      .catch((e: unknown) => toast.error(e instanceof Error ? e.message : 'Failed to load'))
      .finally(() => setLoading(false));
  }, [toast]);

  if (loading) return <Spinner />;

  return (
    <div className="grid gap-5 md:grid-cols-2">
      <section className="space-y-3">
        <h2 className="text-lg font-semibold">{t('attendanceOps.policies')}</h2>
        {policies.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('attendanceOps.noPolicies')}</p>
        ) : (
          <Table>
            <THead>
              <TR>
                <TH>{t('common.name')}</TH>
                <TH className="text-end">{t('attendanceOps.grace')}</TH>
                <TH className="text-end">{t('attendanceOps.absentAfter')}</TH>
              </TR>
            </THead>
            <TBody>
              {policies.map((p) => (
                <TR key={p.id}>
                  <TD>
                    {p.name}{' '}
                    {p.isDefault ? (
                      <Badge tone="success">{t('attendanceOps.default')}</Badge>
                    ) : null}
                  </TD>
                  <TD className="text-end font-mono text-xs">{p.graceMinutes}m</TD>
                  <TD className="text-end font-mono text-xs">{p.absentAfterMinutes}m</TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </section>
      <section className="space-y-3">
        <h2 className="text-lg font-semibold">{t('attendanceOps.shifts')}</h2>
        {shifts.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('attendanceOps.noShifts')}</p>
        ) : (
          <Table>
            <THead>
              <TR>
                <TH>{t('common.name')}</TH>
                <TH>{t('attendanceOps.window')}</TH>
                <TH className="text-end">{t('attendanceOps.break')}</TH>
              </TR>
            </THead>
            <TBody>
              {shifts.map((s) => (
                <TR key={s.id}>
                  <TD>
                    {s.name}{' '}
                    <span className="text-xs text-muted-foreground">{humanStatus(s.kind)}</span>
                  </TD>
                  <TD className="font-mono text-xs" dir="ltr">
                    {s.expectedCheckIn}–{s.expectedCheckOut}
                  </TD>
                  <TD className="text-end font-mono text-xs">{s.breakMinutes}m</TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </section>
    </div>
  );
}
