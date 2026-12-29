'use client';

import { useEffect, useMemo, useState } from 'react';
import dynamic from 'next/dynamic';
import { useI18n } from '@/components/i18n-provider';
import { useConfirm } from '@/components/confirm';
import { usePrincipal } from '@/components/shell';
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, useToast } from '@munaxa/ui';
import { homeLocationApi, type HomeLocation } from '@/lib/home-location';
import type { MapFocus, MapStop } from '@/app/(app)/fleet/live-map';
import { PlaceSearch } from '@/app/(app)/fleet/place-search';

// The map library only runs in the browser.
const LiveMap = dynamic(() => import('@/app/(app)/fleet/live-map').then((m) => m.LiveMap), {
  ssr: false,
  loading: () => (
    <div className="h-[420px] animate-pulse rounded-xl border bg-muted md:h-[560px]" />
  ),
});

const DATE_LOCALE: Record<string, string> = { en: 'en-GB', ar: 'ar-JO' };

/**
 * Where the child lives (owner, 27 Dec 2026). At registration the office turns the screen to the
 * parent, who points at their home on the map. A child with no shared stop is picked up at home,
 * and the driver sees it on the Driver app's map. A parent may later move it up to 2 km from the
 * point saved here; the office then sees it here and on the Transport page.
 */
/** Office roles only (bus:assign or bus:manage): nobody else is shown a child's home. */
export function HomeLocationCard(props: { studentId: string; name: string }) {
  const held = new Set(usePrincipal().permissions);
  const office = held.has('*') || held.has('bus:manage') || held.has('bus:assign');
  return office ? <OfficeHomeLocationCard {...props} /> : null;
}

function OfficeHomeLocationCard({ studentId, name }: { studentId: string; name: string }) {
  const { t, locale } = useI18n();
  const toast = useToast();
  const confirm = useConfirm();

  const [home, setHome] = useState<HomeLocation | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const [placing, setPlacing] = useState(false);
  const [picked, setPicked] = useState<{ lat: number; lng: number } | null>(null);
  const [focus, setFocus] = useState<MapFocus | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    homeLocationApi
      .get(studentId)
      .then((r) => {
        if (!active) return;
        setHome(r.home);
        // With a parent's asked place, the map fits both pins instead.
        if (r.home && !r.home.pending) {
          setFocus({ lat: r.home.lat, lng: r.home.lng, key: Date.now() });
        }
      })
      .catch(() => active && setUnavailable(true))
      .finally(() => active && setLoaded(true));
    return () => {
      active = false;
    };
  }, [studentId]);

  const date = useMemo(
    () =>
      new Intl.DateTimeFormat(DATE_LOCALE[locale] ?? 'en-GB', {
        day: 'numeric',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
      }),
    [locale],
  );

  // The map shows the point being chosen, or the saved home and the parent's asked place.
  const shown = picked ?? (home ? { lat: home.lat, lng: home.lng } : null);
  const asked = !picked && home?.confirmed && home.pending ? home.pending : null;
  const points: MapStop[] = shown
    ? [
        {
          id: 'home',
          name: asked ? t('transport.home.oldPlace') : t('transport.home.title'),
          lat: shown.lat,
          lng: shown.lng,
          ...(asked ? { badge: '1', filled: true } : {}),
        },
        ...(asked
          ? [
              {
                id: 'asked',
                name: t('transport.home.newPlace'),
                lat: asked.lat,
                lng: asked.lng,
                badge: '2',
              },
            ]
          : []),
      ]
    : [];
  const km = (m: number) =>
    new Intl.NumberFormat(DATE_LOCALE[locale] ?? 'en-GB', { maximumFractionDigits: 1 }).format(
      m / 1000,
    );

  if (unavailable) return null;

  async function save() {
    if (!picked) return;
    setBusy(true);
    try {
      const r = await homeLocationApi.save(studentId, picked.lat, picked.lng);
      setHome(r.home);
      setPicked(null);
      setPlacing(false);
      toast.success(t('transport.home.saved'));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function decide(approve: boolean) {
    if (!home) return;
    setBusy(true);
    try {
      const at = home.pending?.requestedAt ?? home.parentChangedAt;
      const r = approve
        ? await homeLocationApi.confirm(studentId, at)
        : await homeLocationApi.refuse(studentId, at);
      setHome(r.home);
      if (r.home) setFocus({ lat: r.home.lat, lng: r.home.lng, key: Date.now() });
      toast.success(t(approve ? 'transport.home.accepted' : 'transport.home.refused'));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    const ok = await confirm({
      title: t('transport.home.removeTitle'),
      description: t('transport.home.removeBody').replace('{name}', name),
      confirmLabel: t('transport.home.remove'),
    });
    if (!ok) return;
    try {
      await homeLocationApi.remove(studentId);
      setHome(null);
      setPicked(null);
      toast.success(t('transport.home.removed'));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    }
  }

  const status = !home ? null : !home.confirmed ? (
    <Badge tone="warning">{t('transport.home.waiting')}</Badge>
  ) : home.pending?.metres != null ? (
    <Badge tone="warning">
      {t('transport.home.changeWaiting').replace('{km}', km(home.pending.metres))}
    </Badge>
  ) : home.parentChangedAt ? (
    <Badge tone="warning">
      {t('transport.home.movedByParent').replace(
        '{date}',
        date.format(new Date(home.parentChangedAt)),
      )}
    </Badge>
  ) : (
    <Badge tone="success">
      {t('transport.home.savedOn').replace('{date}', date.format(new Date(home.updatedAt)))}
    </Badge>
  );

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <CardTitle>{t('transport.home.title')}</CardTitle>
            <p className="text-sm text-muted-foreground">{t('transport.home.help')}</p>
          </div>
          {status}
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        {!loaded ? null : !home && !placing ? (
          <p className="text-sm text-muted-foreground">{t('transport.home.none')}</p>
        ) : null}
        {home && !home.confirmed ? (
          <p className="text-sm">{t('transport.home.waitingHelp')}</p>
        ) : null}
        {asked?.metres != null ? (
          <p className="text-sm">
            {t('transport.home.changeHelp').replace('{km}', km(asked.metres))}
          </p>
        ) : null}
        {placing ? (
          <div
            role="status"
            className="rounded-lg border border-primary/40 bg-primary/10 px-3 py-2 text-sm"
          >
            {t('transport.home.pickHint')}
          </div>
        ) : null}
        {placing ? (
          <PlaceSearch
            onPick={(hit) =>
              setFocus({ lat: hit.lat, lng: hit.lng, zoom: hit.zoom, key: Date.now() })
            }
          />
        ) : null}
        {placing || home ? (
          <LiveMap
            buses={[]}
            stops={points}
            path={null}
            focus={focus}
            placing={placing}
            onPick={(lat, lng) => setPicked({ lat, lng })}
            onSelectBus={() => undefined}
            ariaLabel={t('transport.home.mapLabel')}
            unavailableText={t('transport.live.mapUnavailable')}
            language={locale}
          />
        ) : null}
        <div className="flex flex-wrap gap-2">
          {placing ? (
            <>
              <Button size="sm" onClick={() => void save()} disabled={!picked || busy}>
                {t('transport.home.save')}
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  setPlacing(false);
                  setPicked(null);
                }}
                disabled={busy}
              >
                {t('common.cancel')}
              </Button>
            </>
          ) : (
            <>
              <Button size="sm" onClick={() => setPlacing(true)}>
                {home ? t('transport.home.move') : t('transport.home.set')}
              </Button>
              {home && (!home.confirmed || home.pending) ? (
                <>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => void decide(true)}
                    disabled={busy}
                  >
                    {home.confirmed ? t('transport.home.approve') : t('transport.home.accept')}
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => void decide(false)}
                    disabled={busy}
                  >
                    {home.confirmed ? t('transport.home.refuse') : t('transport.home.remove')}
                  </Button>
                </>
              ) : home?.parentChangedAt ? (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => void decide(true)}
                  disabled={busy}
                >
                  {t('transport.home.markSeen')}
                </Button>
              ) : null}
              {home ? (
                <Button size="sm" variant="ghost" onClick={() => void remove()}>
                  {t('transport.home.remove')}
                </Button>
              ) : null}
            </>
          )}
        </div>
        <p className="text-xs text-muted-foreground">{t('transport.home.privacy')}</p>
      </CardContent>
    </Card>
  );
}
