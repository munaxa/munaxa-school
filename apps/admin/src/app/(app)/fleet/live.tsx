'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import dynamic from 'next/dynamic';
import { useI18n } from '@/components/i18n-provider';
import { useConfirm } from '@/components/confirm';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  EmptyState,
  Field,
  Select,
  useToast,
} from '@munaxa/ui';
import {
  LIVE_REFRESH_MS,
  busLiveApi,
  routeOrderApi,
  driverName,
  type LiveBus,
  type TripSummary,
} from '@/lib/bus-live';
import type { MapFocus, MapStop } from './live-map';
import type { TransportData } from './lib';
import { AddStopForm, StopStudentsDialog } from './stops';
import { RouteOrderPanel, type RoutePreview } from './route-order';
import { busApi, type BusStop } from '@/lib/bus';
import { DateValue } from '@/components/calendar/calendar';

// The map library only runs in the browser.
const LiveMap = dynamic(() => import('./live-map').then((m) => m.LiveMap), {
  ssr: false,
  loading: () => (
    <div className="h-[420px] animate-pulse rounded-xl border bg-muted md:h-[560px]" />
  ),
});

const DATE_LOCALE: Record<string, string> = { en: 'en-GB', ar: 'ar-JO' };

/** Local midnight of a yyyy-mm-dd day, or of today. */
function dayStart(value: string): Date {
  const [y, m, d] = value.split('-').map(Number);
  return y && m && d ? new Date(y, m - 1, d) : new Date(new Date().setHours(0, 0, 0, 0));
}

function todayValue(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/**
 * Live buses: where every bus on a trip is now (refreshed every 10 seconds), ending a trip a
 * driver forgot, the last 30 days of trips with their paths, and placing stops on the map so
 * parents see their stop and how far the bus is.
 */
export function LiveBuses({ data, canManage }: { data: TransportData; canManage: boolean }) {
  const { t, locale } = useI18n();
  const confirm = useConfirm();
  const toast = useToast();

  const [buses, setBuses] = useState<LiveBus[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [checkedAt, setCheckedAt] = useState<Date | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [focus, setFocus] = useState<MapFocus | null>(null);

  const [routeId, setRouteId] = useState('');
  const [placingStop, setPlacingStop] = useState<string | null>(null);
  const [placed, setPlaced] = useState<Record<string, { lat: number; lng: number }>>({});
  const [studentsOf, setStudentsOf] = useState<BusStop | null>(null);
  const [placingSchool, setPlacingSchool] = useState(false);
  const [schoolKey, setSchoolKey] = useState(0);
  const [preview, setPreview] = useState<RoutePreview | null>(null);

  const [day, setDay] = useState(todayValue);
  const [trips, setTrips] = useState<TripSummary[] | null>(null);
  const [tripsError, setTripsError] = useState<string | null>(null);
  const [shownTrip, setShownTrip] = useState<string | null>(null);
  const [path, setPath] = useState<[number, number][] | null>(null);

  const time = useMemo(
    () =>
      new Intl.DateTimeFormat(DATE_LOCALE[locale] ?? 'en-GB', {
        hour: '2-digit',
        minute: '2-digit',
      }),
    [locale],
  );
  const timeWithSeconds = useMemo(
    () =>
      new Intl.DateTimeFormat(DATE_LOCALE[locale] ?? 'en-GB', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      }),
    [locale],
  );

  const refresh = useCallback(async () => {
    try {
      setBuses(await busLiveApi.live());
      setError(null);
      setCheckedAt(new Date());
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoaded(true);
    }
  }, []);

  // Every 10 seconds while the page is open and visible.
  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void refresh();
    }, LIVE_REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [refresh]);

  const loadTrips = useCallback(async () => {
    const from = dayStart(day);
    const to = new Date(from.getTime() + 86_400_000);
    try {
      setTrips(await busLiveApi.trips(from, to));
      setTripsError(null);
    } catch (e) {
      setTrips([]);
      setTripsError(e instanceof Error ? e.message : String(e));
    }
  }, [day]);

  useEffect(() => {
    void loadTrips();
  }, [loadTrips]);

  const onRoad = buses.filter((b) => b.trip !== null);
  const label = (b: { plateNumber: string; label: string | null }) =>
    b.label ? `${b.label} · ${b.plateNumber}` : b.plateNumber;

  const mapBuses = useMemo(
    () =>
      buses.flatMap((b) =>
        b.trip?.position
          ? [
              {
                id: b.id,
                label: b.label ?? b.plateNumber,
                lat: b.trip.position.lat,
                lng: b.trip.position.lng,
                fresh: b.trip.position.fresh,
                selected: b.id === selected,
              },
            ]
          : [],
      ),
    [buses, selected],
  );

  const routes = data.routes.filter((r) => !r.disabledAt);
  const routeStops = useMemo(
    () =>
      (data.stopsByRoute[routeId] ?? []).map((s) => {
        const moved = placed[s.id];
        return moved ? { ...s, lat: moved.lat, lng: moved.lng } : s;
      }),
    [data.stopsByRoute, routeId, placed],
  );
  // On the map: the chosen route's stops, or every placed stop.
  const mapStops: MapStop[] = useMemo(() => {
    // The route's order, numbered, while a route is chosen.
    if (routeId && preview) return preview.stops;
    const all = routeId
      ? routeStops
      : Object.values(data.stopsByRoute)
          .flat()
          .map((s) => (placed[s.id] ? { ...s, ...placed[s.id] } : s));
    return all.flatMap((s) =>
      s.lat !== null && s.lng !== null ? [{ id: s.id, name: s.name, lat: s.lat, lng: s.lng }] : [],
    );
  }, [routeId, routeStops, data.stopsByRoute, placed, preview]);

  const placingName = routeStops.find((s) => s.id === placingStop)?.name ?? '';

  const pick = useCallback(
    async (lat: number, lng: number) => {
      if (placingSchool) {
        setPlacingSchool(false);
        try {
          await routeOrderApi.setSchool(lat, lng);
          setSchoolKey((k) => k + 1);
          toast.success(t('transport.order.schoolPlaced'));
        } catch (e) {
          toast.error(e instanceof Error ? e.message : String(e));
        }
        return;
      }
      if (!placingStop) return;
      const id = placingStop;
      setPlacingStop(null);
      try {
        const stop = await busLiveApi.placeStop(id, lat, lng);
        setPlaced((prev) => ({ ...prev, [id]: { lat: stop.lat ?? lat, lng: stop.lng ?? lng } }));
        toast.success(t('transport.live.stopPlaced'));
      } catch (e) {
        toast.error(e instanceof Error ? e.message : String(e));
      }
    },
    [placingStop, placingSchool, toast, t],
  );

  // How many children wait at each stop (the rest of a route is picked up at home).
  const childrenAt = useMemo(() => {
    const m = new Map<string, number>();
    for (const a of data.assignments) {
      if (a.stopId) m.set(a.stopId, (m.get(a.stopId) ?? 0) + 1);
    }
    return m;
  }, [data.assignments]);

  const addedStop = (stop: BusStop) => {
    data.setStopsByRoute((prev) => ({
      ...prev,
      [stop.routeId]: [...(prev[stop.routeId] ?? []), stop],
    }));
    // Next: the office clicks the map where the bus stops.
    setPlacingStop(stop.id);
  };

  const removeStop = async (stop: BusStop) => {
    const ok = await confirm({
      title: t('transport.stops.removeTitle'),
      description: t('transport.stops.removeBody').replace('{stop}', stop.name),
      confirmLabel: t('transport.stops.remove'),
    });
    if (!ok) return;
    try {
      await busApi.deleteStop(stop.id);
      data.setStopsByRoute((prev) => ({
        ...prev,
        [stop.routeId]: (prev[stop.routeId] ?? []).filter((s) => s.id !== stop.id),
      }));
      if (placingStop === stop.id) setPlacingStop(null);
      // Its children stay on the route, now with no stop.
      for (const a of data.assignments) {
        if (a.stopId === stop.id) data.mergeAssignment({ ...a, stopId: null });
      }
      toast.success(t('transport.stops.removed'));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    }
  };

  const select = (bus: LiveBus) => {
    setSelected(bus.id);
    const p = bus.trip?.position;
    if (p) setFocus({ lat: p.lat, lng: p.lng, key: Date.now() });
  };

  const endTrip = async (bus: LiveBus) => {
    if (!bus.trip) return;
    const ok = await confirm({
      title: t('transport.live.endTitle'),
      description: t('transport.live.endBody').replace('{bus}', label(bus)),
      confirmLabel: t('transport.live.endTrip'),
    });
    if (!ok) return;
    try {
      await busLiveApi.endTrip(bus.trip.tripId);
      toast.success(t('transport.live.ended'));
      await Promise.all([refresh(), loadTrips()]);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    }
  };

  const showPath = async (trip: TripSummary) => {
    if (shownTrip === trip.id) {
      setShownTrip(null);
      setPath(null);
      return;
    }
    try {
      const points = await busLiveApi.path(trip.id);
      setShownTrip(trip.id);
      setPath(points.map((p) => [p.lng, p.lat]));
      if (points.length === 0) toast.error(t('transport.live.noPath'));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    }
  };

  const status = (bus: LiveBus) => {
    if (!bus.trip) return <Badge tone="muted">{t('transport.live.notOnTrip')}</Badge>;
    if (!bus.trip.position) return <Badge tone="warning">{t('transport.live.waiting')}</Badge>;
    return bus.trip.position.fresh ? (
      <Badge tone="success">{t('transport.live.live')}</Badge>
    ) : (
      <Badge tone="warning">{t('transport.live.noSignal')}</Badge>
    );
  };

  const endReason = (trip: TripSummary) =>
    trip.endedAt === null
      ? t('transport.live.onTheRoad')
      : trip.endReason === 'OFFICE'
        ? t('transport.live.endedByOffice')
        : trip.endReason === 'TIMEOUT'
          ? t('transport.live.endedAuto')
          : trip.endReason === 'IDLE'
            ? t('transport.live.endedIdle')
            : t('transport.live.endedByDriver');

  return (
    <div className="space-y-6">
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="space-y-2">
          {placingSchool ? (
            <div
              role="status"
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-primary/40 bg-primary/10 px-3 py-2 text-sm"
            >
              <span>{t('transport.order.placeSchoolHint')}</span>
              <Button size="sm" variant="outline" onClick={() => setPlacingSchool(false)}>
                {t('common.cancel')}
              </Button>
            </div>
          ) : null}
          {placingStop ? (
            <div
              role="status"
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-primary/40 bg-primary/10 px-3 py-2 text-sm"
            >
              <span>{t('transport.live.placeHint').replace('{stop}', placingName)}</span>
              <Button size="sm" variant="outline" onClick={() => setPlacingStop(null)}>
                {t('common.cancel')}
              </Button>
            </div>
          ) : null}
          <LiveMap
            buses={mapBuses}
            stops={mapStops}
            path={path ?? (routeId ? (preview?.path ?? null) : null)}
            focus={focus}
            placing={placingStop !== null || placingSchool}
            onPick={(lat, lng) => void pick(lat, lng)}
            onSelectBus={(id) => {
              const bus = buses.find((b) => b.id === id);
              if (bus) select(bus);
            }}
            ariaLabel={t('transport.live.mapLabel')}
            unavailableText={t('transport.live.mapUnavailable')}
            language={locale}
          />
          <p className="text-xs text-muted-foreground">
            {checkedAt
              ? t('transport.live.checked').replace('{time}', timeWithSeconds.format(checkedAt))
              : t('common.loading')}
            {' · '}
            {t('transport.live.privacy')}
          </p>
        </div>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center justify-between gap-2 text-base">
              <span>{t('transport.live.title')}</span>
              <Badge tone={onRoad.length > 0 ? 'success' : 'muted'}>
                {t('transport.live.onRoadCount').replace('{count}', String(onRoad.length))}
              </Badge>
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {error ? (
              <p className="text-sm text-destructive" role="alert">
                {t('transport.live.loadError')}
              </p>
            ) : null}
            {loaded && buses.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t('transport.live.noBuses')}</p>
            ) : null}
            <ul className="space-y-2">
              {[...buses]
                .sort((a, b) => Number(b.trip !== null) - Number(a.trip !== null))
                .map((bus) => (
                  <li
                    key={bus.id}
                    className={`rounded-lg border p-3 text-sm ${
                      bus.id === selected ? 'border-primary bg-primary/5' : ''
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        className="text-start font-semibold hover:underline disabled:no-underline"
                        disabled={!bus.trip?.position}
                        onClick={() => select(bus)}
                      >
                        {label(bus)}
                      </button>
                      {status(bus)}
                    </div>
                    <div className="mt-1 text-muted-foreground">
                      {[bus.route?.name, driverName(bus.driver, locale)]
                        .filter(Boolean)
                        .join(' · ') || t('transport.live.noRouteOrDriver')}
                    </div>
                    {bus.trip ? (
                      <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                        <span>
                          {t('transport.live.startedAt').replace(
                            '{time}',
                            time.format(new Date(bus.trip.startedAt)),
                          )}
                          {bus.trip.position
                            ? ` · ${t('transport.live.lastSeen').replace(
                                '{time}',
                                timeWithSeconds.format(new Date(bus.trip.position.at)),
                              )}`
                            : ''}
                        </span>
                        {canManage ? (
                          <Button size="sm" variant="outline" onClick={() => void endTrip(bus)}>
                            {t('transport.live.endTrip')}
                          </Button>
                        ) : null}
                      </div>
                    ) : null}
                  </li>
                ))}
            </ul>
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">{t('transport.live.stopsTitle')}</CardTitle>
            <p className="text-sm text-muted-foreground">{t('transport.live.stopsHelp')}</p>
          </CardHeader>
          <CardContent className="space-y-3">
            <Field label={t('transport.area.route')}>
              <Select
                value={routeId}
                onChange={(e) => {
                  setRouteId(e.target.value);
                  setPlacingStop(null);
                }}
              >
                <option value="">{t('transport.live.allRoutes')}</option>
                {routes.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </Select>
            </Field>
            {routeId !== '' && canManage ? (
              <AddStopForm routeId={routeId} stops={routeStops} onAdded={addedStop} />
            ) : null}
            {routeId === '' ? null : routeStops.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t('transport.stops.none')}</p>
            ) : (
              <ul className="divide-y rounded-lg border">
                {routeStops.map((stop) => {
                  const at =
                    stop.lat !== null && stop.lng !== null
                      ? { lat: stop.lat, lng: stop.lng }
                      : null;
                  const onMap = at !== null;
                  return (
                    <li
                      key={stop.id}
                      className="flex items-center justify-between gap-2 p-2 text-sm"
                    >
                      <span className="min-w-0">
                        <span className="font-medium">{stop.name}</span>
                        {stop.pickupTime ? (
                          <span className="text-muted-foreground"> · {stop.pickupTime}</span>
                        ) : null}
                        <span className="block text-xs text-muted-foreground">
                          {t('transport.stops.children').replace(
                            '{n}',
                            String(childrenAt.get(stop.id) ?? 0),
                          )}
                        </span>
                      </span>
                      <span className="flex shrink-0 items-center gap-2">
                        <Badge tone={onMap ? 'success' : 'muted'}>
                          {onMap ? t('transport.live.onMap') : t('transport.live.notOnMap')}
                        </Badge>
                        {at ? (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => setFocus({ ...at, key: Date.now() })}
                          >
                            {t('transport.live.show')}
                          </Button>
                        ) : null}
                        {canManage ? (
                          <Button
                            size="sm"
                            variant={placingStop === stop.id ? 'secondary' : 'outline'}
                            onClick={() =>
                              setPlacingStop((cur) => (cur === stop.id ? null : stop.id))
                            }
                          >
                            {onMap ? t('transport.live.move') : t('transport.live.place')}
                          </Button>
                        ) : null}
                        {canManage ? (
                          <Button size="sm" variant="outline" onClick={() => setStudentsOf(stop)}>
                            {t('transport.stops.students')}
                          </Button>
                        ) : null}
                        {canManage ? (
                          <Button
                            size="sm"
                            variant="ghost"
                            aria-label={t('transport.stops.remove')}
                            onClick={() => void removeStop(stop)}
                          >
                            ✕
                          </Button>
                        ) : null}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
            {routeId !== '' ? (
              <p className="text-xs text-muted-foreground">{t('transport.stops.homeNote')}</p>
            ) : null}
            {routeId !== '' && canManage ? (
              <RouteOrderPanel
                key={routeId}
                routeId={routeId}
                reloadKey={schoolKey}
                placingSchool={placingSchool}
                onPlaceSchool={() => {
                  setPlacingStop(null);
                  setPlacingSchool(true);
                }}
                onPreview={setPreview}
              />
            ) : null}
            <StopStudentsDialog
              key={studentsOf?.id ?? 'none'}
              data={data}
              stop={studentsOf}
              onClose={() => setStudentsOf(null)}
            />
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">{t('transport.live.historyTitle')}</CardTitle>
            <p className="text-sm text-muted-foreground">{t('transport.live.historyHelp')}</p>
          </CardHeader>
          <CardContent className="space-y-3">
            <Field label={t('transport.live.day')}>
              <DateValue
                value={day}
                max={todayValue()}
                required
                onChange={(value) => {
                  setDay(value || todayValue());
                  setShownTrip(null);
                  setPath(null);
                }}
              />
            </Field>
            {tripsError ? (
              <p className="text-sm text-destructive" role="alert">
                {tripsError}
              </p>
            ) : trips === null ? (
              <p className="text-sm text-muted-foreground">{t('common.loading')}</p>
            ) : trips.length === 0 ? (
              <EmptyState
                title={t('transport.live.noTrips')}
                description={t('transport.live.noTripsHelp')}
              />
            ) : (
              <ul className="divide-y rounded-lg border">
                {trips.map((trip) => (
                  <li key={trip.id} className="flex items-center justify-between gap-2 p-2 text-sm">
                    <span className="min-w-0">
                      <span className="font-medium">{label(trip.bus)}</span>
                      <span className="block text-xs text-muted-foreground">
                        {time.format(new Date(trip.startedAt))}
                        {trip.endedAt ? `–${time.format(new Date(trip.endedAt))}` : ''}
                        {' · '}
                        {driverName(trip.driver, locale)}
                        {' · '}
                        {endReason(trip)}
                      </span>
                    </span>
                    <Button
                      size="sm"
                      variant={shownTrip === trip.id ? 'secondary' : 'outline'}
                      disabled={trip.pointCount === 0}
                      onClick={() => void showPath(trip)}
                    >
                      {shownTrip === trip.id
                        ? t('transport.live.hidePath')
                        : t('transport.live.showPath')}
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
