'use client';

import { useCallback, useEffect, useState } from 'react';
import { Shell } from '@/components/shell';
import { Button, Field, Select, Spinner, useToast } from '@munaxa/ui';
import { useI18n } from '@/components/i18n-provider';
import {
  attendanceSettingsApi,
  type AttendanceSettings,
  type AttendanceSourceMode,
  type TransportMethod,
} from '@/lib/attendance-settings';

const MODES: { value: AttendanceSourceMode; labelKey: string; helpKey: string }[] = [
  {
    value: 'TEACHER_ONLY',
    labelKey: 'settingsAttendance.teacherOnly',
    helpKey: 'settingsAttendance.teacherOnlyHelp',
  },
  {
    value: 'GATE_ARRIVAL',
    labelKey: 'settingsAttendance.gateArrival',
    helpKey: 'settingsAttendance.gateArrivalHelp',
  },
  {
    value: 'BUS_ARRIVAL',
    labelKey: 'settingsAttendance.busArrival',
    helpKey: 'settingsAttendance.busArrivalHelp',
  },
  {
    value: 'HYBRID',
    labelKey: 'settingsAttendance.hybrid',
    helpKey: 'settingsAttendance.hybridHelp',
  },
];
const BUS_METHODS: TransportMethod[] = ['NFC', 'RFID', 'QR', 'MANUAL'];

/**
 * Attendance settings (owner, 22 Dec 2026): two panels side by side, changed together and kept
 * only on Save. Cancel puts back what is saved.
 */
export default function AttendanceSettingsPage() {
  const toast = useToast();
  const { t } = useI18n();
  const [saved, setSaved] = useState<AttendanceSettings | null>(null);
  const [draft, setDraft] = useState<AttendanceSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const got = await attendanceSettingsApi.get();
      setSaved(got);
      setDraft(got);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to load');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading) {
    return (
      <Shell>
        <Spinner />
      </Shell>
    );
  }
  if (!saved || !draft) return <Shell>{null}</Shell>;
  const s = draft;
  const dirty =
    s.mode !== saved.mode ||
    s.presenceEnabled !== saved.presenceEnabled ||
    s.transportEnabled !== saved.transportEnabled ||
    s.busMethod !== saved.busMethod;

  function change(patch: Partial<AttendanceSettings>) {
    setDraft((cur) => (cur ? { ...cur, ...patch } : cur));
  }

  async function save() {
    setBusy(true);
    try {
      const next = await attendanceSettingsApi.update({
        mode: s.mode,
        presenceEnabled: s.presenceEnabled,
        transportEnabled: s.transportEnabled,
        busMethod: s.busMethod,
      });
      setSaved(next);
      setDraft(next);
      toast.success(t('common.saved'));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to save');
    } finally {
      setBusy(false);
    }
  }

  const mode = MODES.find((m) => m.value === s.mode);

  return (
    <Shell>
      <div className="w-full space-y-6">
        <div>
          <h1 className="font-display text-2xl font-semibold">{t('settingsAttendance.title')}</h1>
          <p className="text-muted-foreground text-sm">{t('settingsAttendance.subtitle')}</p>
        </div>

        <div className="grid items-start gap-5 lg:grid-cols-2">
          <section className="school-panel space-y-4 p-6">
            <h2 className="text-lg font-semibold">{t('settingsAttendance.source')}</h2>
            <Field label={t('settingsAttendance.sourceMode')}>
              <Select
                value={s.mode}
                onChange={(e) => change({ mode: e.target.value as AttendanceSourceMode })}
              >
                {MODES.map((m) => (
                  <option key={m.value} value={m.value}>
                    {t(m.labelKey)}
                  </option>
                ))}
              </Select>
            </Field>
            <p className="text-muted-foreground text-sm">{mode ? t(mode.helpKey) : ''}</p>
          </section>

          <section className="school-panel space-y-4 p-6">
            <h2 className="text-lg font-semibold">{t('settingsAttendance.modules')}</h2>
            <div className="grid gap-4 sm:grid-cols-3">
              <Field label={t('settingsAttendance.presenceTracking')}>
                <Select
                  value={s.presenceEnabled ? 'on' : 'off'}
                  onChange={(e) => change({ presenceEnabled: e.target.value === 'on' })}
                >
                  <option value="off">{t('settingsAttendance.off')}</option>
                  <option value="on">{t('settingsAttendance.on')}</option>
                </Select>
              </Field>
              <Field label={t('settingsAttendance.transportTracking')}>
                <Select
                  value={s.transportEnabled ? 'on' : 'off'}
                  onChange={(e) => change({ transportEnabled: e.target.value === 'on' })}
                >
                  <option value="off">{t('settingsAttendance.off')}</option>
                  <option value="on">{t('settingsAttendance.on')}</option>
                </Select>
              </Field>
              <Field label={t('settingsAttendance.busMethod')}>
                <Select
                  value={s.busMethod}
                  onChange={(e) => change({ busMethod: e.target.value as TransportMethod })}
                >
                  {BUS_METHODS.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
            <p className="text-muted-foreground text-sm">{t('settingsAttendance.busMethodHelp')}</p>
          </section>
        </div>

        <div className="flex gap-2">
          <Button onClick={() => void save()} disabled={!dirty || busy}>
            {busy ? t('common.saving') : t('common.save')}
          </Button>
          <Button variant="outline" onClick={() => setDraft(saved)} disabled={!dirty || busy}>
            {t('common.cancel')}
          </Button>
        </div>
      </div>
    </Shell>
  );
}
