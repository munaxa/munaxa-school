'use client';

import { useCallback, useEffect, useState } from 'react';
import { Shell } from '@/components/shell';
import { useI18n } from '@/components/i18n-provider';
import { useConfirm } from '@/components/confirm';
import { RowMenu, type RowMenuItem } from '@/components/table-parts';
import {
  communicationApi,
  type Announcement,
  type AnnouncementInput,
  type AnnouncementSend,
} from '@/lib/communication';
import { loadSectionOptions } from '@/lib/pickers';
import {
  Badge,
  Button,
  EmptyState,
  EntityPicker,
  Field,
  Input,
  PageHeader,
  Select,
  TBody,
  TD,
  TH,
  THead,
  TR,
  Table,
  Textarea,
} from '@munaxa/ui';

// Walkthrough L-6: one class can be targeted from this screen (SECTION, with its class).
const AUDIENCES = ['ALL', 'PARENTS', 'TEACHERS', 'STUDENTS', 'SECTION'] as const;
const SENDS: AnnouncementSend[] = ['NOW', 'LATER', 'DRAFT'];

interface Form {
  titleEn: string;
  bodyEn: string;
  titleAr: string;
  bodyAr: string;
  audience: string;
  sectionId: string;
  send: AnnouncementSend;
  /** The browser's local time, as a datetime-local input holds it. */
  publishAt: string;
}

const EMPTY: Form = {
  titleEn: '',
  bodyEn: '',
  titleAr: '',
  bodyAr: '',
  audience: 'ALL',
  sectionId: '',
  send: 'NOW',
  publishAt: '',
};

/** An ISO time as a datetime-local value in the viewer's own time zone. */
function toLocalInput(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function formOf(a: Announcement): Form {
  const english = a.titleEn !== null || a.titleAr === null;
  return {
    titleEn: english ? (a.titleEn ?? a.title) : '',
    bodyEn: english ? (a.bodyEn ?? a.body) : '',
    titleAr: a.titleAr ?? '',
    bodyAr: a.bodyAr ?? '',
    audience: a.audience,
    sectionId: a.sectionId ?? '',
    send: a.status === 'SCHEDULED' ? 'LATER' : 'DRAFT',
    publishAt: toLocalInput(a.publishAt),
  };
}

/**
 * Announcements (owner, 26 Dec 2026: "like Work"): the office writes the title and the message in
 * English, Arabic or both, for everyone, parents, teachers, students or one class, and sends it now,
 * at a set time, or keeps a draft. Drafts and planned ones can be changed or deleted; a sent one can
 * only be withdrawn, which takes it off every phone. There is no read count.
 */
export default function CommunicationPage() {
  const { t, locale } = useI18n();
  const confirm = useConfirm();
  const [list, setList] = useState<Announcement[]>([]);
  const [form, setForm] = useState<Form>(EMPTY);
  const [editing, setEditing] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setList(await communicationApi.listAnnouncements());
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const when = (iso: string | null) =>
    iso
      ? new Intl.DateTimeFormat(locale === 'ar' ? 'ar-JO-u-nu-latn' : 'en-GB', {
          day: 'numeric',
          month: 'short',
          year: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
        }).format(new Date(iso))
      : '—';

  function stateOf(a: Announcement): { label: string; tone: 'success' | 'warning' | 'muted' } {
    if (a.status === 'SENT') {
      return {
        label: t('communication.state.sent').replace('{when}', when(a.sentAt ?? a.createdAt)),
        tone: 'success',
      };
    }
    if (a.status === 'SCHEDULED') {
      return {
        label: t('communication.state.planned').replace('{when}', when(a.publishAt)),
        tone: 'warning',
      };
    }
    if (a.status === 'DRAFT') return { label: t('communication.state.draft'), tone: 'muted' };
    return { label: t('communication.state.withdrawn'), tone: 'muted' };
  }

  function reset() {
    setForm(EMPTY);
    setEditing(null);
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setMessage(null);
    if (form.audience === 'SECTION' && !form.sectionId) {
      setError(t('communication.chooseClass'));
      return;
    }
    const hasEn = form.titleEn.trim() !== '' || form.bodyEn.trim() !== '';
    const hasAr = form.titleAr.trim() !== '' || form.bodyAr.trim() !== '';
    if (!hasEn && !hasAr) {
      setError(t('communication.writeOne'));
      return;
    }
    if (form.send === 'LATER' && !form.publishAt) {
      setError(t('communication.chooseTime'));
      return;
    }
    const input: AnnouncementInput = {
      ...(hasEn ? { titleEn: form.titleEn, bodyEn: form.bodyEn } : {}),
      ...(hasAr ? { titleAr: form.titleAr, bodyAr: form.bodyAr } : {}),
      audience: form.audience,
      ...(form.audience === 'SECTION' ? { sectionId: form.sectionId } : {}),
      send: form.send,
      ...(form.send === 'LATER' ? { publishAt: new Date(form.publishAt).toISOString() } : {}),
    };
    setSaving(true);
    try {
      const res = editing
        ? await communicationApi.update(editing, input)
        : await communicationApi.create(input);
      setMessage(
        res.status === 'SENT'
          ? t('communication.published').replace('{count}', String(res.recipients))
          : res.status === 'SCHEDULED'
            ? t('communication.plannedDone').replace('{when}', when(res.publishAt))
            : t('communication.draftSaved'),
      );
      reset();
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed');
    } finally {
      setSaving(false);
    }
  }

  async function act(run: () => Promise<string | null>) {
    setError(null);
    setMessage(null);
    try {
      const done = await run();
      if (done) setMessage(done);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed');
    }
  }

  function menuFor(a: Announcement): RowMenuItem[] {
    if (a.status === 'DRAFT' || a.status === 'SCHEDULED') {
      return [
        {
          label: t('communication.change'),
          onSelect: () => {
            setEditing(a.id);
            setForm(formOf(a));
          },
        },
        {
          label: t('communication.sendNow'),
          onSelect: () =>
            void act(async () => {
              const res = await communicationApi.sendNow(a.id);
              if (editing === a.id) reset();
              return t('communication.published').replace('{count}', String(res.recipients));
            }),
        },
        {
          label: t('common.delete'),
          destructive: true,
          onSelect: () =>
            void act(async () => {
              if (!(await confirm({ description: t('communication.deleteConfirm') }))) return null;
              await communicationApi.remove(a.id);
              if (editing === a.id) reset();
              return null;
            }),
        },
      ];
    }
    if (a.status === 'SENT') {
      return [
        {
          label: t('communication.withdraw'),
          destructive: true,
          onSelect: () =>
            void act(async () => {
              const ok = await confirm({
                description: t('communication.withdrawConfirm'),
                confirmLabel: t('communication.withdraw'),
              });
              if (!ok) return null;
              await communicationApi.withdraw(a.id);
              return t('communication.withdrawn');
            }),
        },
      ];
    }
    return [];
  }

  async function toggleWhatsApp(enabled: boolean) {
    try {
      await communicationApi.setFlag('whatsapp_bridge', enabled);
      setMessage(`WhatsApp bridge ${enabled ? 'enabled' : 'disabled'}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed');
    }
  }

  const shownTitle = (a: Announcement) =>
    locale === 'ar' ? (a.titleAr ?? a.title) : (a.titleEn ?? a.title);

  return (
    <Shell>
      <div className="w-full space-y-6">
        <PageHeader title={t('nav.communication')} description={t('communication.pageHint')} />
        {message ? <p className="text-sm text-accent-cool">{message}</p> : null}
        {error ? (
          <p className="text-sm text-destructive" role="alert">
            {error}
          </p>
        ) : null}
        {/* The announcements on the left, the form at the side (owner's School look, 21 Dec 2026). */}
        <div className="grid items-start gap-5 lg:grid-cols-[1fr_24rem]">
          <section className="min-w-0 space-y-3">
            <h2 className="text-[17px] font-semibold">{t('communication.sent')}</h2>
            <Table>
              <THead>
                <TR>
                  <TH>{t('communication.announcement')}</TH>
                  <TH>{t('communication.audience')}</TH>
                  <TH>{t('communication.stateLabel')}</TH>
                  <TH className="w-12">
                    <span className="sr-only">{t('communication.more')}</span>
                  </TH>
                </TR>
              </THead>
              <TBody>
                {list.map((a) => {
                  const state = stateOf(a);
                  return (
                    <TR key={a.id}>
                      <TD>
                        <span className="block font-medium">{shownTitle(a)}</span>
                        {a.titleEn && a.titleAr ? (
                          <span className="block text-xs text-muted-foreground">
                            {t('communication.bothLanguages')}
                          </span>
                        ) : null}
                      </TD>
                      <TD>
                        <Badge tone="muted">{t(`communication.audiences.${a.audience}`)}</Badge>
                      </TD>
                      <TD>
                        <Badge tone={state.tone}>{state.label}</Badge>
                      </TD>
                      <TD className="text-end">
                        <RowMenu label={t('communication.more')} items={menuFor(a)} />
                      </TD>
                    </TR>
                  );
                })}
                {list.length === 0 ? (
                  <TR>
                    <TD colSpan={4}>
                      <EmptyState title={t('communication.noAnnouncements')} />
                    </TD>
                  </TR>
                ) : null}
              </TBody>
            </Table>
          </section>
          <aside className="space-y-5">
            <section className="school-panel p-5">
              <h3 className="mb-4 text-[17px] font-semibold">
                {editing
                  ? t('communication.changeAnnouncement')
                  : t('communication.newAnnouncement')}
              </h3>
              <form onSubmit={(e) => void save(e)} className="space-y-3">
                <p className="text-xs text-muted-foreground">{t('communication.languagesHint')}</p>
                <Field label={t('communication.titleEn')}>
                  <Input
                    dir="ltr"
                    maxLength={200}
                    value={form.titleEn}
                    onChange={(e) => setForm({ ...form, titleEn: e.target.value })}
                  />
                </Field>
                <Field label={t('communication.bodyEn')}>
                  <Textarea
                    dir="ltr"
                    className="h-24"
                    maxLength={4000}
                    value={form.bodyEn}
                    onChange={(e) => setForm({ ...form, bodyEn: e.target.value })}
                  />
                </Field>
                <Field label={t('communication.titleAr')}>
                  <Input
                    dir="rtl"
                    maxLength={200}
                    value={form.titleAr}
                    onChange={(e) => setForm({ ...form, titleAr: e.target.value })}
                  />
                </Field>
                <Field label={t('communication.bodyAr')}>
                  <Textarea
                    dir="rtl"
                    className="h-24"
                    maxLength={4000}
                    value={form.bodyAr}
                    onChange={(e) => setForm({ ...form, bodyAr: e.target.value })}
                  />
                </Field>
                <Field label={t('communication.audience')}>
                  <Select
                    value={form.audience}
                    onChange={(e) => setForm({ ...form, audience: e.target.value, sectionId: '' })}
                  >
                    {AUDIENCES.map((a) => (
                      <option key={a} value={a}>
                        {t(`communication.audiences.${a}`)}
                      </option>
                    ))}
                  </Select>
                </Field>
                {form.audience === 'SECTION' ? (
                  <Field label={t('communication.class')}>
                    <EntityPicker
                      value={form.sectionId}
                      onChange={(id) => setForm({ ...form, sectionId: id })}
                      load={loadSectionOptions}
                      placeholder={t('communication.chooseClass')}
                    />
                  </Field>
                ) : null}
                <Field label={t('communication.when')}>
                  <Select
                    value={form.send}
                    onChange={(e) => setForm({ ...form, send: e.target.value as AnnouncementSend })}
                  >
                    {SENDS.map((s) => (
                      <option key={s} value={s}>
                        {t(`communication.sends.${s}`)}
                      </option>
                    ))}
                  </Select>
                </Field>
                {form.send === 'LATER' ? (
                  <Field label={t('communication.sendAt')}>
                    <Input
                      type="datetime-local"
                      value={form.publishAt}
                      min={toLocalInput(new Date().toISOString())}
                      onChange={(e) => setForm({ ...form, publishAt: e.target.value })}
                    />
                  </Field>
                ) : null}
                <p className="text-xs text-muted-foreground">{t('communication.lockScreenHint')}</p>
                <div className="flex gap-2">
                  <Button type="submit" className="flex-1" disabled={saving}>
                    {t(`communication.save.${form.send}`)}
                  </Button>
                  {editing ? (
                    <Button type="button" variant="outline" onClick={reset}>
                      {t('common.cancel')}
                    </Button>
                  ) : null}
                </div>
                <p className="text-xs text-muted-foreground">{t('communication.reachHint')}</p>
              </form>
            </section>
            <section className="school-panel space-y-3 p-5">
              <h3 className="text-[17px] font-semibold">{t('communication.whatsappBridge')}</h3>
              <div className="flex gap-2">
                <Button size="sm" onClick={() => void toggleWhatsApp(true)}>
                  {t('communication.enable')}
                </Button>
                <Button size="sm" variant="outline" onClick={() => void toggleWhatsApp(false)}>
                  {t('communication.disable')}
                </Button>
              </div>
            </section>
          </aside>
        </div>
      </div>
    </Shell>
  );
}
