'use client';

import { authFetch } from './auth';
import type { BusStop } from './bus';

/** A driver's name in both languages, as the live endpoints return it. */
export interface LiveDriver {
  id?: string;
  firstNameEn: string;
  lastNameEn: string;
  firstNameAr: string;
  lastNameAr: string;
  personalPhone?: string | null;
}

/** The bus's last position on an open trip. `fresh`: received in the last two minutes. */
export interface LivePosition {
  lat: number;
  lng: number;
  heading: number | null;
  at: string;
  fresh: boolean;
}

export interface LiveTrip {
  tripId: string;
  tripRound: number | null;
  startedAt: string;
  position: LivePosition | null;
}

/** `GET /bus/live`: every bus, with its open trip (null when it is not on the road). */
export interface LiveBus {
  id: string;
  plateNumber: string;
  label: string | null;
  tripRound: number | null;
  route: { id: string; name: string } | null;
  driver: LiveDriver | null;
  trip: LiveTrip | null;
}

export type TripEndReason = 'DRIVER' | 'OFFICE' | 'TIMEOUT' | 'IDLE';

/** `GET /bus/trips`: trips that started in a time range (at most 31 days, kept 30 days). */
export interface TripSummary {
  id: string;
  busId: string;
  tripRound: number | null;
  startedAt: string;
  endedAt: string | null;
  endReason: TripEndReason | null;
  pointCount: number;
  bus: { plateNumber: string; label: string | null };
  driver: Omit<LiveDriver, 'id' | 'personalPhone'>;
}

export interface TripPoint {
  lat: number;
  lng: number;
  speed: number | null;
  heading: number | null;
  recordedAt: string;
}

async function json<T>(res: Response): Promise<T> {
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { message?: string | string[] };
    const message = Array.isArray(body.message) ? body.message.join(', ') : body.message;
    throw new Error(message ?? `Request failed (${res.status})`);
  }
  return (await res.json()) as T;
}

export const busLiveApi = {
  live: () => authFetch('/bus/live').then((r) => json<LiveBus[]>(r)),
  trips: (from: Date, to: Date, busId?: string) => {
    const q = new URLSearchParams({ from: from.toISOString(), to: to.toISOString() });
    if (busId) q.set('busId', busId);
    return authFetch(`/bus/trips?${q.toString()}`).then((r) => json<TripSummary[]>(r));
  },
  path: (tripId: string) =>
    authFetch(`/bus/trips/${encodeURIComponent(tripId)}/points`).then((r) => json<TripPoint[]>(r)),
  endTrip: (tripId: string) =>
    authFetch(`/bus/trips/${encodeURIComponent(tripId)}/end`, { method: 'POST' }).then((r) =>
      json<{ id: string; endedAt: string | null; endReason: TripEndReason | null }>(r),
    ),
  placeStop: (stopId: string, lat: number, lng: number) =>
    authFetch(`/bus/routes/stops/${encodeURIComponent(stopId)}/location`, {
      method: 'PATCH',
      body: JSON.stringify({ lat, lng }),
    }).then((r) => json<BusStop>(r)),
};

/** The driver's name in the page's language. */
export function driverName(driver: Omit<LiveDriver, 'id'> | null, locale: string): string | null {
  if (!driver) return null;
  const ar = `${driver.firstNameAr} ${driver.lastNameAr}`.trim();
  const en = `${driver.firstNameEn} ${driver.lastNameEn}`.trim();
  return locale === 'ar' && ar !== '' ? ar : en;
}

/** How fast the page asks again: the driver app sends a position about every 10 seconds. */
export const LIVE_REFRESH_MS = 10_000;
