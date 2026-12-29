'use client';

import { authFetch } from './auth';

/**
 * Where a child lives (owner, 27 Dec 2026). The office saves it, usually with the parent pointing
 * at the map at registration; a parent may later ask to move it up to `maxMoveMetres` from the
 * office's point (`anchor`). Every parent change waits for the office (owner, 29 Dec 2026):
 * `pending` is the asked place, while drivers keep `lat`/`lng`. `confirmed` false: a parent's first
 * point, nothing approved yet (drivers don't see it).
 */
export interface HomeLocation {
  lat: number;
  lng: number;
  anchor: { lat: number; lng: number } | null;
  confirmed: boolean;
  source: 'OFFICE' | 'PARENT';
  parentChangedAt: string | null;
  pending: {
    lat: number;
    lng: number;
    requestedAt: string | null;
    /** From the approved place; null while nothing is approved. */
    metres: number | null;
  } | null;
  updatedAt: string;
  maxMoveMetres: number;
}

export interface HomeToReview {
  studentId: string;
  student: {
    firstNameEn: string;
    lastNameEn: string;
    firstNameAr: string;
    lastNameAr: string;
    studentNumber: string | null;
  };
  home: HomeLocation;
}

async function json<T>(res: Response): Promise<T> {
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { message?: string | string[] };
    const message = Array.isArray(body.message) ? body.message.join(', ') : body.message;
    throw new Error(message ?? `Request failed (${res.status})`);
  }
  return (await res.json()) as T;
}

const path = (studentId: string) => `/bus/home-locations/students/${encodeURIComponent(studentId)}`;

export const homeLocationApi = {
  get: (studentId: string) =>
    authFetch(path(studentId)).then((r) => json<{ home: HomeLocation | null }>(r)),
  save: (studentId: string, lat: number, lng: number) =>
    authFetch(path(studentId), { method: 'PUT', body: JSON.stringify({ lat, lng }) }).then((r) =>
      json<{ home: HomeLocation }>(r),
    ),
  /** Approve the asked place (or mark an older, already used parent move as seen). */
  confirm: (studentId: string, requestedAt?: string | null) =>
    authFetch(`${path(studentId)}/confirm`, {
      method: 'POST',
      body: JSON.stringify(requestedAt ? { requestedAt } : {}),
    }).then((r) => json<{ home: HomeLocation }>(r)),
  /** Keep the approved place; a refused first point is removed (`home` null). */
  refuse: (studentId: string, requestedAt?: string | null) =>
    authFetch(`${path(studentId)}/refuse`, {
      method: 'POST',
      body: JSON.stringify(requestedAt ? { requestedAt } : {}),
    }).then((r) => json<{ home: HomeLocation | null }>(r)),
  remove: (studentId: string) =>
    authFetch(path(studentId), { method: 'DELETE' }).then(async (r) => {
      if (!r.ok) await json(r);
    }),
  review: () => authFetch('/bus/home-locations/review').then((r) => json<HomeToReview[]>(r)),
};
