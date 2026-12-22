'use client';

import { useCallback, useEffect, useState } from 'react';
import type { Route } from 'next';
import { Shell } from '@/components/shell';
import { useI18n } from '@/components/i18n-provider';
import { usePrincipal } from '@/components/shell';
import {
  Badge,
  EmptyState,
  Field,
  Input,
  Select,
  TBody,
  TD,
  TH,
  THead,
  TR,
  Table,
  useToast,
} from '@munaxa/ui';
import { PageTitle, SideForm, TablePanel, WithSidePanel } from '@/components/side-form';
import { StatCard, StatLead } from '@/components/stat-board';
import { OpenLink, RowEnd, RowMenu } from '@/components/table-parts';
import { useConfirm } from '@/components/confirm';
import {
  JOB_POSTING_STATUSES,
  recruitmentApi,
  type JobPosting,
  type JobPostingStatus,
} from '@/lib/people';

const TONE: Record<JobPostingStatus, 'default' | 'success' | 'warning' | 'muted'> = {
  DRAFT: 'muted',
  OPEN: 'success',
  CLOSED: 'warning',
  FILLED: 'default',
};

export default function RecruitmentPage() {
  const { t } = useI18n();
  const principal = usePrincipal();
  const canManage = principal.permissions.includes('recruitment:manage') || principal.isPlatform;
  const toast = useToast();
  const confirm = useConfirm();
  const [postings, setPostings] = useState<JobPosting[]>([]);
  const [loading, setLoading] = useState(true);
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setPostings(await recruitmentApi.listPostings());
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function create() {
    if (!title.trim()) return;
    setBusy(true);
    try {
      await recruitmentApi.createPosting({ title: title.trim(), status: 'OPEN' });
      setTitle('');
      toast.success(t('common.saved'));
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed');
    } finally {
      setBusy(false);
    }
  }

  async function setStatus(p: JobPosting, status: JobPostingStatus) {
    try {
      await recruitmentApi.updatePosting(p.id, { status });
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed');
    }
  }

  async function remove(p: JobPosting) {
    if (!(await confirm())) return;
    try {
      await recruitmentApi.removePosting(p.id);
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed');
    }
  }

  if (loading) {
    return (
      <Shell>
        <p className="text-muted-foreground">{t('common.loading')}</p>
      </Shell>
    );
  }

  const open = postings.filter((p) => p.status === 'OPEN');
  const applicants = postings.reduce((n, p) => n + p._count.applicants, 0);

  return (
    <Shell>
      <div className="w-full space-y-6">
        <PageTitle
          title={t('hr.recruitment')}
          back={{ href: '/people/employees', label: t('nav.hr') }}
        />

        <section className="grid gap-4 lg:grid-cols-[1fr_1.6fr]">
          <StatLead
            value={open.length}
            label={t('hr.recruitmentPage.openLead')}
            hint={t('hr.recruitmentPage.openHint')}
          />
          <div className="grid gap-4">
            <StatCard label={t('hr.jobPostings')} value={postings.length} />
            <StatCard label={t('hr.recruitmentPage.applicants')} value={applicants} />
          </div>
        </section>

        <WithSidePanel
          panel={
            canManage ? (
              <SideForm
                title={t('hr.newPosting')}
                onSubmit={() => void create()}
                onCancel={() => setTitle('')}
                submitLabel={t('common.add')}
                busy={busy}
                disabled={!title.trim()}
              >
                <Field label={t('hr.jobTitle')}>
                  <Input
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Math Teacher"
                  />
                </Field>
              </SideForm>
            ) : undefined
          }
        >
          <TablePanel>
            <Table>
              <THead>
                <TR>
                  <TH>{t('hr.jobTitle')}</TH>
                  <TH>{t('common.status')}</TH>
                  <TH>{t('hr.recruitmentPage.applicants')}</TH>
                  <TH className="w-24" aria-label={t('common.actions')} />
                </TR>
              </THead>
              <TBody>
                {postings.map((p) => (
                  <TR key={p.id}>
                    <TD className="font-semibold">{p.title}</TD>
                    <TD>
                      {canManage ? (
                        <Select
                          className="w-36"
                          aria-label={`${t('common.status')}: ${p.title}`}
                          value={p.status}
                          onChange={(e) => void setStatus(p, e.target.value as JobPostingStatus)}
                        >
                          {JOB_POSTING_STATUSES.map((s) => (
                            <option key={s} value={s}>
                              {t(`hr.postingStatus.${s}`)}
                            </option>
                          ))}
                        </Select>
                      ) : (
                        <Badge tone={TONE[p.status]}>{t(`hr.postingStatus.${p.status}`)}</Badge>
                      )}
                    </TD>
                    <TD>{p._count.applicants}</TD>
                    <TD>
                      <RowEnd>
                        <OpenLink
                          label={t('hr.recruitmentPage.open')}
                          href={`/people/recruitment/${p.id}` as Route}
                        />
                        {canManage ? (
                          <RowMenu
                            label={t('common.actions')}
                            items={[
                              {
                                label: t('common.delete'),
                                destructive: true,
                                onSelect: () => void remove(p),
                              },
                            ]}
                          />
                        ) : null}
                      </RowEnd>
                    </TD>
                  </TR>
                ))}
                {postings.length === 0 ? (
                  <TR>
                    <TD colSpan={4}>
                      <EmptyState title={t('hr.noPostings')} />
                    </TD>
                  </TR>
                ) : null}
              </TBody>
            </Table>
          </TablePanel>
        </WithSidePanel>
      </div>
    </Shell>
  );
}
