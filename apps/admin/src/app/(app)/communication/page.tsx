'use client';

import { useCallback, useEffect, useState } from 'react';
import { Shell } from '@/components/shell';
import { useI18n } from '@/components/i18n-provider';
import { communicationApi, type Announcement } from '@/lib/communication';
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
const EMPTY = { title: '', body: '', audience: 'ALL', sectionId: '' };

export default function CommunicationPage() {
  const { t } = useI18n();
  const [list, setList] = useState<Announcement[]>([]);
  const [form, setForm] = useState(EMPTY);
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

  async function publish(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      if (form.audience === 'SECTION' && !form.sectionId) {
        setError(t('communication.chooseClass'));
        return;
      }
      const { sectionId, ...rest } = form;
      const res = await communicationApi.publish(
        rest.audience === 'SECTION' ? { ...rest, sectionId } : rest,
      );
      setMessage(t('communication.published').replace('{count}', String(res.recipients)));
      setForm(EMPTY);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed');
    }
  }

  async function toggleWhatsApp(enabled: boolean) {
    try {
      await communicationApi.setFlag('whatsapp_bridge', enabled);
      setMessage(`WhatsApp bridge ${enabled ? 'enabled' : 'disabled'}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed');
    }
  }

  return (
    <Shell>
      <div className="mx-auto max-w-7xl space-y-6">
        <PageHeader title={t('nav.communication')} description={t('communication.pageHint')} />
        {message ? <p className="text-sm text-accent-cool">{message}</p> : null}
        {error ? (
          <p className="text-sm text-destructive" role="alert">
            {error}
          </p>
        ) : null}
        {/* Sent announcements on the left, the new one at the side (owner's School look, 21 Dec 2026). */}
        <div className="grid items-start gap-5 lg:grid-cols-[1fr_22rem]">
          <section className="min-w-0 space-y-3">
            <h2 className="text-[17px] font-semibold">{t('communication.sent')}</h2>
            <Table>
              <THead>
                <TR>
                  <TH>{t('communication.announcement')}</TH>
                  <TH className="text-end">{t('communication.audience')}</TH>
                </TR>
              </THead>
              <TBody>
                {list.map((a) => (
                  <TR key={a.id}>
                    <TD>{a.title}</TD>
                    <TD className="text-end">
                      <Badge tone="muted">{t(`communication.audiences.${a.audience}`)}</Badge>
                    </TD>
                  </TR>
                ))}
                {list.length === 0 ? (
                  <TR>
                    <TD colSpan={2}>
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
                {t('communication.newAnnouncement')}
              </h3>
              <form onSubmit={(e) => void publish(e)} className="space-y-3">
                <Field label={t('communication.title')}>
                  <Input
                    value={form.title}
                    onChange={(e) => setForm({ ...form, title: e.target.value })}
                    required
                  />
                </Field>
                <Field label={t('communication.body')}>
                  <Textarea
                    className="h-24"
                    value={form.body}
                    onChange={(e) => setForm({ ...form, body: e.target.value })}
                    required
                  />
                </Field>
                <div className="grid gap-3">
                  <Field label={t('communication.audience')}>
                    <Select
                      value={form.audience}
                      onChange={(e) =>
                        setForm({ ...form, audience: e.target.value, sectionId: '' })
                      }
                    >
                      {AUDIENCES.map((a) => (
                        <option key={a} value={a}>
                          {t(`communication.audiences.${a}`)}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Button type="submit" className="w-full">
                    {t('communication.publish')}
                  </Button>
                </div>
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
