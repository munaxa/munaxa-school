'use client';

import { useMemo, useState } from 'react';
import { useI18n } from '@/components/i18n-provider';
import { Button, Checkbox, Dialog, Field, Input, useToast } from '@munaxa/ui';
import { busApi, type BusStop } from '@/lib/bus';
import { runBulk, type TransportData } from './lib';

/**
 * Shared stops (owner, 27 Dec 2026): the office adds a stop, places it on the map, and picks the
 * children who wait there. Children with no stop are picked up at home (where the office saved it).
 */

/** Add a stop to a route; `onAdded` then lets the office click the map to place it. */
export function AddStopForm({
  routeId,
  stops,
  onAdded,
}: {
  routeId: string;
  stops: BusStop[];
  onAdded: (stop: BusStop) => void;
}) {
  const { t } = useI18n();
  const toast = useToast();
  const [name, setName] = useState('');
  const [time, setTime] = useState('');
  const [busy, setBusy] = useState(false);

  async function add() {
    if (!name.trim()) return;
    setBusy(true);
    try {
      const stop = await busApi.createStop({
        routeId,
        name: name.trim(),
        sequence: stops.reduce((max, s) => Math.max(max, s.sequence), 0) + 1,
        ...(time ? { pickupTime: time } : {}),
      });
      setName('');
      setTime('');
      onAdded(stop);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      className="flex flex-wrap items-end gap-2 rounded-lg border border-dashed p-2"
      onSubmit={(e) => {
        e.preventDefault();
        void add();
      }}
    >
      <Field label={t('transport.stops.name')} className="min-w-40 flex-1">
        <Input
          value={name}
          maxLength={150}
          onChange={(e) => setName(e.target.value)}
          placeholder={t('transport.stops.namePlaceholder')}
        />
      </Field>
      <Field label={t('transport.stops.time')}>
        <Input type="time" value={time} onChange={(e) => setTime(e.target.value)} dir="ltr" />
      </Field>
      <Button type="submit" size="sm" disabled={busy || !name.trim()}>
        {t('transport.stops.add')}
      </Button>
    </form>
  );
}

/**
 * Pick the children of a route who wait at one stop (unticked children go back to home). Render it
 * with `key={stop?.id}`.
 */
export function StopStudentsDialog({
  data,
  stop,
  onClose,
}: {
  data: TransportData;
  stop: BusStop | null;
  onClose: () => void;
}) {
  const { t, locale } = useI18n();
  const toast = useToast();
  const rows = useMemo(
    () => (stop ? data.rows.filter((r) => r.assignment?.routeId === stop.routeId) : []),
    [data.rows, stop],
  );
  // Opened with a new `key` for each stop, so this starts from the stop's own children.
  const [chosen, setChosen] = useState<Set<string>>(
    () =>
      new Set(
        rows.filter((r) => stop && r.assignment?.stopId === stop.id).map((r) => r.student.id),
      ),
  );
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const stopName = useMemo(() => {
    const m = new Map<string, string>();
    for (const s of stop ? (data.stopsByRoute[stop.routeId] ?? []) : []) m.set(s.id, s.name);
    return m;
  }, [data.stopsByRoute, stop]);

  const q = query.trim().toLowerCase();
  const shown = rows.filter(
    (r) => !q || r.name.toLowerCase().includes(q) || r.nameAr.includes(query.trim()),
  );

  async function save() {
    if (!stop) return;
    const changed = rows.filter((r) => {
      const was = r.assignment?.stopId === stop.id;
      return was !== chosen.has(r.student.id);
    });
    setBusy(true);
    try {
      const { ok, failed } = await runBulk(
        changed.map((r) => r.student.id),
        async (studentId) => {
          const row = rows.find((r) => r.student.id === studentId)!;
          const round = row.assignment?.tripRound ?? null;
          const a = await busApi.assign({
            studentId,
            routeId: stop.routeId,
            ...(chosen.has(studentId) ? { stopId: stop.id } : {}),
            ...(round ? { tripRound: round } : {}),
          });
          data.mergeAssignment(a);
        },
      );
      if (failed === 0) toast.success(t('transport.stops.saved').replace('{n}', String(ok)));
      else toast.error(`${ok} ✓ · ${failed} ✕`);
      if (failed === 0) onClose();
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open={stop !== null}
      onClose={onClose}
      title={stop ? t('transport.stops.studentsTitle').replace('{stop}', stop.name) : ''}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="outline" size="sm" onClick={onClose} disabled={busy}>
            {t('common.cancel')}
          </Button>
          <Button size="sm" onClick={() => void save()} disabled={busy}>
            {t('common.save')}
          </Button>
        </div>
      }
    >
      <div className="space-y-3">
        <p className="text-sm text-muted-foreground">{t('transport.stops.studentsHelp')}</p>
        <Input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t('fleet.searchStudents')}
        />
        {rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('transport.stops.noStudents')}</p>
        ) : (
          <ul className="max-h-80 divide-y overflow-y-auto rounded-lg border">
            {shown.map((r) => {
              const other =
                r.assignment?.stopId && r.assignment.stopId !== stop?.id
                  ? stopName.get(r.assignment.stopId)
                  : null;
              return (
                <li key={r.student.id} className="p-2 text-sm">
                  <Checkbox
                    checked={chosen.has(r.student.id)}
                    onChange={(e) =>
                      setChosen((prev) => {
                        const next = new Set(prev);
                        if (e.target.checked) next.add(r.student.id);
                        else next.delete(r.student.id);
                        return next;
                      })
                    }
                    label={`${locale === 'ar' && r.nameAr ? r.nameAr : r.name}${
                      other
                        ? ` · ${t('transport.stops.nowAt').replace('{stop}', other)}`
                        : !r.assignment?.stopId
                          ? ` · ${t('transport.stops.atHome')}`
                          : ''
                    }`}
                  />
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </Dialog>
  );
}
