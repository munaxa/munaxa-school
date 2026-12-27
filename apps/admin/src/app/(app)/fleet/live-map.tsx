'use client';

import { useEffect, useRef, useState } from 'react';
import type { GeoJSONSource, LngLatBounds, Map as MapLibreMap, Marker } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { MAP_BASE_URL } from './map-host';

/**
 * Munaxa's own map (munaxa-platform infra/maps): one OpenStreetMap file in the PMTiles format with
 * its styles, fonts and icons, served from maps.munaxa.com. Nothing is fetched from an outside map
 * service. NEXT_PUBLIC_MAP_BASE_URL changes the host at build time; next.config.mjs allows its
 * origin in the page's connect-src.
 */

/** The style for the page's theme and language (Arabic labels in Arabic, English otherwise). */
export function mapStyleUrl(dark: boolean, language: string): string {
  const lang = language === 'ar' ? 'ar' : 'en';
  return `${MAP_BASE_URL}/styles/${dark ? 'dark' : 'light'}-${lang}.json`;
}

/** MapLibre's worker, served by this site (same origin, so worker-src 'self' covers it). */
const WORKER_URL = '/maplibre/maplibre-gl-worker.mjs';

/** Amman, when there is nothing on the map yet. */
const DEFAULT_CENTER: [number, number] = [35.91, 31.95];

export interface MapBus {
  id: string;
  label: string;
  lat: number;
  lng: number;
  /** A position from the last two minutes; an older one shows as "no signal". */
  fresh: boolean;
  selected: boolean;
}

export interface MapStop {
  id: string;
  name: string;
  lat: number;
  lng: number;
  /** A short label drawn in the pin, such as its number on the route. */
  badge?: string;
  /** Drawn filled (the school at the end of a route). */
  filled?: boolean;
}

export interface MapFocus {
  lat: number;
  lng: number;
  /** Changes on every request, so asking for the same place twice still moves the map. */
  key: number;
  /** How close to zoom in (a town less than a street); otherwise street level. */
  zoom?: number;
}

/**
 * A design-system colour as rgb(), for the map's own drawing (MapLibre paints with colour strings,
 * not CSS classes): the colour of an element with `className`, read back through a 1 x 1 canvas
 * so any CSS colour form (oklch included) comes out as rgb.
 */
function tokenColor(className: string, fallback: string): string {
  try {
    const probe = document.createElement('span');
    probe.className = className;
    probe.style.display = 'none';
    document.body.appendChild(probe);
    const css = getComputedStyle(probe).color;
    probe.remove();
    const ctx = document.createElement('canvas').getContext('2d');
    if (!ctx || !css) return fallback;
    ctx.fillStyle = css;
    ctx.fillRect(0, 0, 1, 1);
    const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
    return `rgb(${r ?? 0}, ${g ?? 0}, ${b ?? 0})`;
  } catch {
    return fallback;
  }
}

const isDark = (): boolean =>
  typeof document !== 'undefined' && document.documentElement.classList.contains('dark');

const lineFeature = (path: [number, number][]) => ({
  type: 'Feature' as const,
  properties: {},
  geometry: { type: 'LineString' as const, coordinates: path },
});

const stopFeatures = (stops: MapStop[]) => ({
  type: 'FeatureCollection' as const,
  features: stops.map((s) => ({
    type: 'Feature' as const,
    properties: {
      name: s.name,
      ...(s.badge ? { badge: s.badge } : {}),
      ...(s.filled ? { filled: true } : {}),
    },
    geometry: { type: 'Point' as const, coordinates: [s.lng, s.lat] },
  })),
});

export function LiveMap({
  buses,
  stops,
  path,
  focus,
  placing,
  onPick,
  onSelectBus,
  ariaLabel,
  unavailableText,
  language,
}: {
  buses: MapBus[];
  stops: MapStop[];
  /** A past trip's path, [lng, lat] pairs in order, or null. */
  path: [number, number][] | null;
  focus: MapFocus | null;
  /** The office is placing a stop: the cursor is a crosshair and a click calls onPick. */
  placing: boolean;
  onPick: (lat: number, lng: number) => void;
  onSelectBus: (id: string) => void;
  ariaLabel: string;
  unavailableText: string;
  /** The page's language: the map's labels follow it. */
  language: string;
}) {
  const container = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const markers = useRef(new Map<string, Marker>());
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const fitted = useRef(false);
  // Latest values for the map's own event handlers, which are attached once.
  const latest = useRef({ placing, onPick, onSelectBus, stops, path, language });
  latest.current = { placing, onPick, onSelectBus, stops, path, language };

  // Create the map once (the library is only loaded in the browser).
  useEffect(() => {
    let cancelled = false;
    let observer: MutationObserver | null = null;
    const markerMap = markers.current;
    void (async () => {
      try {
        const [maplibregl, { Protocol }] = await Promise.all([
          import('maplibre-gl'),
          import('pmtiles'),
        ]);
        // MapLibre 6 runs a module worker; scripts/copy-map-worker.mjs puts it in public/.
        maplibregl.setWorkerUrl(WORKER_URL);
        // The map file is one PMTiles archive read by byte ranges (no tile server).
        registerPmtiles(maplibregl.addProtocol, Protocol);
        if (cancelled || !container.current) return;
        const map = new maplibregl.Map({
          container: container.current,
          style: mapStyleUrl(isDark(), latest.current.language),
          center: DEFAULT_CENTER,
          zoom: 11,
          attributionControl: { compact: true },
        });
        map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
        mapRef.current = map;

        // Stops and a past path live in the style, so add them again after a style change.
        const addLayers = () => {
          const primary = tokenColor('text-primary', 'rgb(6, 63, 71)');
          const surface = tokenColor('text-background', 'rgb(255, 255, 255)');
          if (!map.getSource('stops')) {
            map.addSource('stops', { type: 'geojson', data: stopFeatures(latest.current.stops) });
            map.addLayer({
              id: 'stops',
              type: 'circle',
              source: 'stops',
              paint: {
                'circle-radius': ['case', ['has', 'badge'], 11, ['has', 'filled'], 9, 6],
                'circle-color': ['case', ['has', 'filled'], primary, surface],
                'circle-stroke-color': primary,
                'circle-stroke-width': 3,
              },
            });
            map.addLayer({
              id: 'stop-badges',
              type: 'symbol',
              source: 'stops',
              filter: ['has', 'badge'],
              layout: {
                'text-field': ['get', 'badge'],
                'text-font': ['Noto Sans Medium'],
                'text-size': 12,
                'text-allow-overlap': true,
                'text-ignore-placement': true,
              },
              paint: { 'text-color': primary },
            });
          }
          if (!map.getSource('path')) {
            map.addSource('path', {
              type: 'geojson',
              data: lineFeature(latest.current.path ?? []),
            });
            map.addLayer(
              {
                id: 'path',
                type: 'line',
                source: 'path',
                layout: { 'line-cap': 'round', 'line-join': 'round' },
                paint: { 'line-color': primary, 'line-width': 4, 'line-opacity': 0.7 },
              },
              'stops',
            );
          }
        };
        map.on('style.load', addLayers);
        map.on('load', () => {
          addLayers();
          if (!cancelled) setReady(true);
        });
        map.on('error', (event) => {
          // A style that cannot load at all (blocked network, wrong address).
          if (!map.isStyleLoaded() && !cancelled && event.error.message) setFailed(true);
        });
        map.on('click', (event) => {
          if (latest.current.placing) latest.current.onPick(event.lngLat.lat, event.lngLat.lng);
        });

        // Follow the page's light/dark switch.
        let dark = isDark();
        observer = new MutationObserver(() => {
          if (isDark() === dark) return;
          dark = isDark();
          // diff: false, so style.load fires and addLayers puts stops and the path back.
          map.setStyle(mapStyleUrl(dark, latest.current.language), { diff: false });
        });
        observer.observe(document.documentElement, {
          attributes: true,
          attributeFilter: ['class'],
        });
      } catch {
        if (!cancelled) setFailed(true);
      }
    })();
    return () => {
      cancelled = true;
      observer?.disconnect();
      markerMap.forEach((m) => m.remove());
      markerMap.clear();
      mapRef.current?.remove();
      mapRef.current = null;
    };
  }, []);

  // Bus markers: one labelled pin per bus with a position.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    void import('maplibre-gl').then((maplibregl) => {
      const seen = new Set<string>();
      for (const bus of buses) {
        seen.add(bus.id);
        let marker = markers.current.get(bus.id);
        if (!marker) {
          const el = document.createElement('button');
          el.type = 'button';
          el.addEventListener('click', (event) => {
            event.stopPropagation();
            latest.current.onSelectBus(bus.id);
          });
          marker = new maplibregl.Marker({ element: el, anchor: 'bottom' })
            .setLngLat([bus.lng, bus.lat])
            .addTo(map);
          markers.current.set(bus.id, marker);
        }
        marker.setLngLat([bus.lng, bus.lat]);
        const el = marker.getElement();
        el.textContent = bus.label;
        el.setAttribute('aria-label', bus.label);
        el.className = [
          'rounded-full px-2.5 py-1 text-xs font-semibold shadow-md ring-2 transition-colors',
          bus.fresh ? 'bg-primary text-primary-foreground' : 'bg-warning text-warning-foreground',
          bus.selected ? 'z-10 ring-ring' : 'ring-background',
        ].join(' ');
      }
      for (const [id, marker] of markers.current) {
        if (!seen.has(id)) {
          marker.remove();
          markers.current.delete(id);
        }
      }
      // The first time there is something to show, frame it.
      if (!fitted.current && (buses.length > 0 || stops.length > 0)) {
        fitted.current = true;
        const points = [
          ...buses.map((b) => [b.lng, b.lat] as [number, number]),
          ...stops.map((s) => [s.lng, s.lat] as [number, number]),
        ];
        fitTo(map, maplibregl.LngLatBounds, points);
      }
    });
  }, [buses, stops, ready]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    void map.getSource<GeoJSONSource>('stops')?.setData(stopFeatures(stops));
  }, [stops, ready]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    void map.getSource<GeoJSONSource>('path')?.setData(lineFeature(path ?? []));
    if (path && path.length > 0) {
      void import('maplibre-gl').then((maplibregl) => fitTo(map, maplibregl.LngLatBounds, path));
    }
  }, [path, ready]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready || !focus) return;
    map.flyTo({ center: [focus.lng, focus.lat], zoom: focus.zoom ?? Math.max(map.getZoom(), 15) });
  }, [focus, ready]);

  // Labels follow the page's language.
  const shownLanguage = useRef(language);
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready || shownLanguage.current === language) return;
    shownLanguage.current = language;
    map.setStyle(mapStyleUrl(isDark(), language), { diff: false });
  }, [language, ready]);

  useEffect(() => {
    const canvas = mapRef.current?.getCanvas();
    if (canvas) canvas.style.cursor = placing ? 'crosshair' : '';
  }, [placing, ready]);

  return (
    <div className="relative h-[420px] overflow-hidden rounded-xl border bg-muted md:h-[560px]">
      {/* Sized by its parent, never `absolute inset-0`: MapLibre adds .maplibregl-map
         (position: relative) to this element, and its stylesheet loads after the app's, so
         `absolute` lost and the map was 0 px tall (blank map in Testing, 3 Dec 2026). */}
      <div ref={container} className="h-full w-full" role="region" aria-label={ariaLabel} />
      {failed ? (
        <div className="absolute inset-0 flex items-center justify-center p-6 text-center text-sm text-muted-foreground">
          {unavailableText}
        </div>
      ) : null}
    </div>
  );
}

let pmtilesRegistered = false;

/** Registers the pmtiles:// protocol once per page (the map may be created more than once). */
function registerPmtiles(
  addProtocol: typeof import('maplibre-gl').addProtocol,
  Protocol: typeof import('pmtiles').Protocol,
): void {
  if (pmtilesRegistered) return;
  pmtilesRegistered = true;
  addProtocol('pmtiles', new Protocol().tile);
}

function fitTo(map: MapLibreMap, Bounds: typeof LngLatBounds, points: [number, number][]): void {
  const first = points[0];
  if (!first) return;
  if (points.length === 1) {
    map.jumpTo({ center: first, zoom: 15 });
    return;
  }
  const bounds = points.reduce((b, p) => b.extend(p), new Bounds(first, first));
  map.fitBounds(bounds, { padding: 60, maxZoom: 16, duration: 0 });
}
