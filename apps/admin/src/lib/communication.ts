'use client';

import { authFetch } from './auth';

export type AnnouncementStatus = 'DRAFT' | 'SCHEDULED' | 'SENT' | 'WITHDRAWN';
export type AnnouncementSend = 'NOW' | 'LATER' | 'DRAFT';

export interface Announcement {
  id: string;
  title: string;
  body: string;
  titleEn: string | null;
  titleAr: string | null;
  bodyEn: string | null;
  bodyAr: string | null;
  audience: string;
  sectionId: string | null;
  status: AnnouncementStatus;
  publishAt: string | null;
  sentAt: string | null;
  createdAt: string;
}

/** What the office writes: each language needs its title and message; one language is enough. */
export interface AnnouncementInput {
  titleEn?: string;
  bodyEn?: string;
  titleAr?: string;
  bodyAr?: string;
  audience: string;
  sectionId?: string;
  send: AnnouncementSend;
  publishAt?: string;
}

async function json<T>(res: Response): Promise<T> {
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { message?: string | string[] };
    const message = Array.isArray(body.message) ? body.message.join(', ') : body.message;
    throw new Error(message ?? `Request failed (${res.status})`);
  }
  return (await res.json()) as T;
}

async function empty(res: Response): Promise<void> {
  if (!res.ok) await json(res);
}

type Sent = Announcement & { recipients: number };

export const communicationApi = {
  listAnnouncements: () => authFetch('/announcements').then((r) => json<Announcement[]>(r)),
  create: (data: AnnouncementInput) =>
    authFetch('/announcements', { method: 'POST', body: JSON.stringify(data) }).then((r) =>
      json<Sent>(r),
    ),
  update: (id: string, data: AnnouncementInput) =>
    authFetch(`/announcements/${id}`, { method: 'PUT', body: JSON.stringify(data) }).then((r) =>
      json<Sent>(r),
    ),
  sendNow: (id: string) =>
    authFetch(`/announcements/${id}/send`, { method: 'POST' }).then((r) => json<Sent>(r)),
  withdraw: (id: string) =>
    authFetch(`/announcements/${id}/withdraw`, { method: 'POST' }).then((r) => empty(r)),
  remove: (id: string) => authFetch(`/announcements/${id}`, { method: 'DELETE' }).then(empty),
  setFlag: (key: string, enabled: boolean) =>
    authFetch(`/feature-flags/${key}`, { method: 'PUT', body: JSON.stringify({ enabled }) }).then(
      (r) => json(r),
    ),
};
