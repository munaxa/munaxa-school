'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Badge, Button, useToast } from '@munaxa/ui';
import { useI18n } from '@/components/i18n-provider';
import {
  routeOrderApi,
  type DrawnRoute,
  type RouteOrder,
  type RouteOrderEntry,
} from '@/lib/bus-live';
import type { MapStop } from './live-map';

/** What the map shows for the route: its points numbered in order, the school, and the road. */
export interface RoutePreview {
  stops: MapStop[];
  path: [number, number][] | null;
}

interface Draft {
  entries: RouteOrderEntry[];
  distanceMetres: number | null;
  durationSeconds: number | null;
  path: [number, number][] | null;
  /** The office moved a point by hand (the road and totals are drawn again on save). */
  changed: boolean;
  unreachable: RouteOrderEntry[];
}

/**
 * "Draw best route" (owner, 27 Dec 2026): the office marks the school once, asks for the best
 * order of the route's stops and homes by driving time, may move a point up or down, and saves.
 * Drivers follow the saved order (the afternoon runs it backwards).
 */
export function RouteOrderPanel({
  routeId,
  reloadKey,
  placingSchool,
  onPlaceSchool,
  onPreview,
}: {
  routeId: string;
  /** Changes when the school was just marked, so the panel loads again. */
  reloadKey: number;
  placingSchool: boolean;
  onPlaceSchool: () => void;
  onPreview: (preview: RoutePreview | null) => void;
}) {
  const { t, locale } = useI18n();
  const toast = useToast();
  const [order, setOrder] = useState<RouteOrder | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState<'draw' | 'save' | 'clear' | null>(null);
  // The road just drawn, kept on screen after saving it (the server never stores a road line).
  const [savedRoad, setSavedRoad] = useState<[number, number][] | null>(null);

  const load = useCallback(async () => {
    try {
      setOrder(await routeOrderApi.get(routeId));
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [routeId]);

  useEffect(() => {
    setDraft(null);
    setSavedRoad(null);
    void load();
  }, [load, reloadKey]);

  const name = useCallback(
    (e: RouteOrderEntry) => (locale === 'ar' && e.nameAr ? e.nameAr : e.name),
    [locale],
  );

  const shown = useMemo(() => draft?.entries ?? order?.entries ?? [], [draft, order]);
  const path = draft ? draft.path : savedRoad;

  // The map follows the list being looked at.
  useEffect(() => {
    if (!order) {
      onPreview(null);
      return;
    }
    const stops: MapStop[] = shown.flatMap((e, i) =>
      e.lat !== null && e.lng !== null
        ? [
            {
              id: `order:${e.key}`,
              name: `${i + 1} · ${name(e)}`,
              badge: String(i + 1),
              lat: e.lat,
              lng: e.lng,
            },
          ]
        : [],
    );
    if (order.school) {
      stops.push({
        id: 'order:school',
        name: t('transport.order.school'),
        filled: true,
        ...order.school,
      });
    }
    onPreview({ stops, path });
  }, [order, shown, path, name, onPreview, t]);

  useEffect(() => () => onPreview(null), [onPreview]);

  const km = (m: number) =>
    new Intl.NumberFormat(locale === 'ar' ? 'ar-JO' : 'en-GB', { maximumFractionDigits: 1 }).format(
      m / 1000,
    );
  const minutes = (s: number) => String(Math.max(1, Math.round(s / 60)));
  const totals = (m: number | null, s: number | null) =>
    m !== null && s !== null
      ? t('transport.order.totals').replace('{km}', km(m)).replace('{min}', minutes(s))
      : null;

  const draw = async () => {
    setBusy('draw');
    try {
      const r: DrawnRoute = await routeOrderApi.draw(routeId);
      setDraft({ ...r, changed: false });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  const move = (i: number, by: -1 | 1) => {
    if (!draft) return;
    const j = i + by;
    if (j < 0 || j >= draft.entries.length) return;
    const entries = [...draft.entries];
    [entries[i], entries[j]] = [entries[j]!, entries[i]!];
    setDraft({
      ...draft,
      entries,
      changed: true,
      path: null,
      distanceMetres: null,
      durationSeconds: null,
    });
  };

  const save = async () => {
    if (!draft) return;
    setBusy('save');
    try {
      setOrder(
        await routeOrderApi.save(
          routeId,
          draft.entries.map((e) => e.key),
        ),
      );
      setSavedRoad(draft.changed ? null : draft.path);
      setDraft(null);
      toast.success(t('transport.order.saved'));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
      void load();
    } finally {
      setBusy(null);
    }
  };

  const clear = async () => {
    setBusy('clear');
    try {
      setOrder(await routeOrderApi.clear(routeId));
      setSavedRoad(null);
      setDraft(null);
      toast.success(t('transport.order.cleared'));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  const changes = order?.saved?.changes ?? null;
  const changeText = useMemo(() => {
    if (!changes) return null;
    const parts: string[] = [];
    if (changes.added.length > 0) {
      parts.push(
        t('transport.order.changedAdded').replace('{names}', changes.added.map(name).join('، ')),
      );
    }
    if (changes.moved.length > 0) {
      parts.push(
        t('transport.order.changedMoved').replace('{names}', changes.moved.map(name).join('، ')),
      );
    }
    if (changes.removed > 0) {
      parts.push(t('transport.order.changedRemoved').replace('{n}', String(changes.removed)));
    }
    return parts.length > 0 ? parts.join(' ') : null;
  }, [changes, name, t]);

  if (error) {
    return (
      <p className="text-sm text-destructive" role="alert">
        {error}
      </p>
    );
  }
  if (!order) return <p className="text-sm text-muted-foreground">{t('common.loading')}</p>;

  const placedCount = shown.filter((e) => e.lat !== null).length;
  const tooMany = placedCount > order.maxPoints;

  return (
    <section className="space-y-3 rounded-lg border p-3" aria-labelledby="route-order-title">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id="route-order-title" className="text-sm font-semibold">
          {t('transport.order.title')}
        </h3>
        {draft ? (
          <Badge tone="warning">{t('transport.order.notSaved')}</Badge>
        ) : order.saved ? (
          <Badge tone="success">{t('transport.order.savedBadge')}</Badge>
        ) : (
          <Badge tone="muted">{t('transport.order.nearestBadge')}</Badge>
        )}
      </div>

      {order.school ? (
        <p className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <span>{t('transport.order.schoolMarked')}</span>
          <Button size="sm" variant="ghost" onClick={onPlaceSchool} disabled={placingSchool}>
            {t('transport.order.moveSchool')}
          </Button>
        </p>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-muted/60 p-2 text-sm">
          <span>{t('transport.order.markSchoolHint')}</span>
          <Button size="sm" variant="outline" onClick={onPlaceSchool} disabled={placingSchool}>
            {t('transport.order.markSchool')}
          </Button>
        </div>
      )}

      {draft ? (
        <p className="text-sm">
          {draft.changed
            ? t('transport.order.movedByHand')
            : (totals(draft.distanceMetres, draft.durationSeconds) ?? '')}
        </p>
      ) : order.saved ? (
        <p className="text-sm text-muted-foreground">
          {[
            t('transport.order.driversFollow'),
            totals(order.saved.distanceMetres, order.saved.durationSeconds),
          ]
            .filter(Boolean)
            .join(' · ')}
        </p>
      ) : (
        <p className="text-sm text-muted-foreground">{t('transport.order.nearestHelp')}</p>
      )}

      {!draft && changeText ? (
        <p role="status" className="rounded-md border border-warning/40 bg-warning/10 p-2 text-sm">
          {t('transport.order.changed')} {changeText}
        </p>
      ) : null}
      {draft && draft.unreachable.length > 0 ? (
        <p role="status" className="rounded-md border border-warning/40 bg-warning/10 p-2 text-sm">
          {t('transport.order.unreachable').replace(
            '{names}',
            draft.unreachable.map(name).join('، '),
          )}
        </p>
      ) : null}

      {shown.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('transport.order.empty')}</p>
      ) : (
        <ol className="divide-y rounded-lg border">
          {shown.map((e, i) => (
            <li key={e.key} className="flex items-center justify-between gap-2 p-2 text-sm">
              <span className="flex min-w-0 items-center gap-2">
                <span className="inline-flex size-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary">
                  {i + 1}
                </span>
                <span className="min-w-0 truncate">{name(e)}</span>
                <Badge tone="muted">
                  {e.kind === 'home' ? t('transport.order.home') : t('transport.order.stop')}
                </Badge>
                {e.lat === null ? (
                  <Badge tone="warning">{t('transport.live.notOnMap')}</Badge>
                ) : null}
              </span>
              {draft ? (
                <span className="flex shrink-0 gap-1">
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label={t('transport.order.up').replace('{name}', name(e))}
                    disabled={i === 0}
                    onClick={() => move(i, -1)}
                  >
                    ↑
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label={t('transport.order.down').replace('{name}', name(e))}
                    disabled={i === shown.length - 1}
                    onClick={() => move(i, 1)}
                  >
                    ↓
                  </Button>
                </span>
              ) : null}
            </li>
          ))}
          {order.school ? (
            <li className="flex items-center gap-2 p-2 text-sm text-muted-foreground">
              <span className="inline-flex size-6 shrink-0 items-center justify-center rounded-full bg-muted text-xs">
                ★
              </span>
              {t('transport.order.school')}
            </li>
          ) : null}
        </ol>
      )}

      {tooMany ? (
        <p className="text-xs text-muted-foreground">
          {t('transport.order.tooMany').replace('{max}', String(order.maxPoints))}
        </p>
      ) : null}
      {!order.planner ? (
        <p className="text-xs text-muted-foreground">{t('transport.order.off')}</p>
      ) : null}

      <div className="flex flex-wrap gap-2">
        {draft ? (
          <>
            <Button size="sm" onClick={() => void save()} disabled={busy !== null}>
              {busy === 'save' ? t('common.saving') : t('transport.order.save')}
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => setDraft(null)}
              disabled={busy !== null}
            >
              {t('common.cancel')}
            </Button>
          </>
        ) : (
          <>
            <Button
              size="sm"
              onClick={() => void draw()}
              disabled={
                busy !== null || !order.planner || !order.school || tooMany || placedCount < 2
              }
            >
              {busy === 'draw' ? t('transport.order.drawing') : t('transport.order.draw')}
            </Button>
            {order.saved ? (
              <Button
                size="sm"
                variant="outline"
                onClick={() => void clear()}
                disabled={busy !== null}
              >
                {t('transport.order.useNearest')}
              </Button>
            ) : null}
          </>
        )}
      </div>
      <p className="text-xs text-muted-foreground">{t('transport.order.afternoon')}</p>
    </section>
  );
}
