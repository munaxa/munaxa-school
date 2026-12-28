'use client';

import { useCallback, useEffect, useState } from 'react';
import { Shell } from '@/components/shell';
import { Select, Spinner, useToast } from '@munaxa/ui';
import { SaveBar, SettingCard, SettingSwitch } from '@/components/setting-card';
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

        <div className="grid items-start gap-4 pb-20 lg:grid-cols-2">
          <SettingCard title={t('settingsAttendance.source')} help={mode ? t(mode.helpKey) : null}>
            <Select
              aria-label={t('settingsAttendance.sourceMode')}
              value={s.mode}
              onChange={(e) => change({ mode: e.target.value as AttendanceSourceMode })}
            >
              {MODES.map((m) => (
                <option key={m.value} value={m.value}>
                  {t(m.labelKey)}
                </option>
              ))}
            </Select>
          </SettingCard>
          <SettingCard
            title={t('settingsAttendance.busMethod')}
            help={t('settingsAttendance.busMethodHelp')}
          >
            <Select
              aria-label={t('settingsAttendance.busMethod')}
              value={s.busMethod}
              onChange={(e) => change({ busMethod: e.target.value as TransportMethod })}
            >
              {BUS_METHODS.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </Select>
          </SettingCard>
          <SettingSwitch
            title={t('settingsAttendance.presenceTracking')}
            help={t('settingsAttendance.presenceHelp')}
            checked={s.presenceEnabled}
            onChange={(on) => change({ presenceEnabled: on })}
          />
          <SettingSwitch
            title={t('settingsAttendance.transportTracking')}
            help={t('settingsAttendance.transportHelp')}
            checked={s.transportEnabled}
            onChange={(on) => change({ transportEnabled: on })}
          />
        </div>

        <SaveBar
          dirty={dirty}
          busy={busy}
          onSave={() => void save()}
          onCancel={() => setDraft(saved)}
        />
      </div>
    </Shell>
  );
}
