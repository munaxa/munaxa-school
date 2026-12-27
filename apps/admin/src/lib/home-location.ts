'use client';

import { authFetch } from './auth';

/**
 * Where a child lives (owner, 27 Dec 2026). The office saves it, usually with the parent pointing
 * at the map at registration; a parent may later move it up to `maxMoveMetres` from the office's
 * point (`anchor`). `confirmed` false: a parent's point waiting for the office (drivers don't see
 * it yet).
 */
export interface HomeLocation {
  lat: number;
  lng: number;
  anchor: { lat: number; lng: number } | null;
  confirmed: boolean;
  source: 'OFFICE' | 'PARENT';
  parentChangedAt: string | null;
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
  confirm: (studentId: string) =>
    authFetch(`${path(studentId)}/confirm`, { method: 'POST' }).then((r) =>
      json<{ home: HomeLocation }>(r),
    ),
  remove: (studentId: string) =>
    authFetch(path(studentId), { method: 'DELETE' }).then(async (r) => {
      if (!r.ok) await json(r);
    }),
  review: () => authFetch('/bus/home-locations/review').then((r) => json<HomeToReview[]>(r)),
};
