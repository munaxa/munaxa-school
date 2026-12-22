'use client';

import { useCallback, useEffect, useState } from 'react';
import { Shell } from '@/components/shell';
import { useI18n } from '@/components/i18n-provider';
import { usePrincipal } from '@/components/shell';
import {
  Badge,
  Button,
  EmptyState,
  Field,
  Input,
  TBody,
  TD,
  TH,
  THead,
  TR,
  Table,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  useToast,
} from '@munaxa/ui';
import { PageTitle, SideForm, TablePanel, WithSidePanel } from '@/components/side-form';
import { StatCard, StatLead } from '@/components/stat-board';
import { PersonCell, RowEnd, RowMenu, initialsOf, shortDate } from '@/components/table-parts';
import { useConfirm } from '@/components/confirm';
import { trainingApi, type TrainingCourse, type TrainingRecord } from '@/lib/people';

export default function TrainingCatalogPage() {
  const { t, locale } = useI18n();
  const principal = usePrincipal();
  const canManage = principal.permissions.includes('training:manage') || principal.isPlatform;
  const toast = useToast();
  const confirm = useConfirm();
  const [courses, setCourses] = useState<TrainingCourse[]>([]);
  const [expiring, setExpiring] = useState<TrainingRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const EMPTY = { title: '', category: '', provider: '', hours: '', mandatory: false };
  const [form, setForm] = useState(EMPTY);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState('courses');

  const load = useCallback(async () => {
    try {
      const [crs, exp] = await Promise.all([
        trainingApi.listCourses(),
        trainingApi.expiring(90).catch(() => [] as TrainingRecord[]),
      ]);
      setCourses(crs);
      setExpiring(exp);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  function reset() {
    setEditingId(null);
    setForm(EMPTY);
  }

  async function save() {
    if (!form.title.trim()) return;
    setBusy(true);
    try {
      const data = {
        title: form.title.trim(),
        mandatory: form.mandatory,
        ...(form.category ? { category: form.category } : {}),
        ...(form.provider ? { provider: form.provider } : {}),
        ...(form.hours ? { hours: Number(form.hours) } : {}),
      };
      if (editingId) await trainingApi.updateCourse(editingId, data);
      else await trainingApi.createCourse(data);
      toast.success(t('common.saved'));
      reset();
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed');
    } finally {
      setBusy(false);
    }
  }

  async function remove(c: TrainingCourse) {
    if (!(await confirm())) return;
    try {
      await trainingApi.removeCourse(c.id);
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

  const mandatory = courses.filter((c) => c.mandatory).length;

  return (
    <Shell>
      <div className="w-full space-y-6">
        <PageTitle
          title={t('hr.training')}
          back={{ href: '/people/employees', label: t('nav.hr') }}
        />

        <section className="grid gap-4 lg:grid-cols-[1fr_1.6fr]">
          <StatLead
            value={expiring.length}
            label={t('hr.trainingPage.endingLead')}
            hint={t('hr.trainingPage.endingHint')}
          />
          <div className="grid gap-4">
            <StatCard label={t('hr.courseCatalog')} value={courses.length} />
            <StatCard label={t('hr.trainingPage.mandatoryCourses')} value={mandatory} />
          </div>
        </section>

        <Tabs value={tab} onValueChange={setTab} className="school-tabs">
          <TabsList>
            <TabsTrigger value="courses">{t('hr.courseCatalog')}</TabsTrigger>
            <TabsTrigger value="ending">{t('hr.expiringCertifications')}</TabsTrigger>
          </TabsList>
          <TabsContent value="courses" className="school-tabpanel">
            <WithSidePanel
              panel={
                canManage ? (
                  <SideForm
                    title={
                      editingId ? t('hr.trainingPage.changeCourse') : t('hr.trainingPage.addCourse')
                    }
                    onSubmit={() => void save()}
                    onCancel={reset}
                    submitLabel={editingId ? t('common.save') : t('common.add')}
                    busy={busy}
                    disabled={!form.title.trim()}
                  >
                    <Field label={t('common.title')}>
                      <Input
                        value={form.title}
                        onChange={(e) => setForm({ ...form, title: e.target.value })}
                      />
                    </Field>
                    <div className="grid grid-cols-2 gap-3">
                      <Field label={t('hr.category')}>
                        <Input
                          value={form.category}
                          onChange={(e) => setForm({ ...form, category: e.target.value })}
                        />
                      </Field>
                      <Field label={t('hr.hours')}>
                        <Input
                          type="number"
                          dir="ltr"
                          min={0}
                          value={form.hours}
                          onChange={(e) => setForm({ ...form, hours: e.target.value })}
                        />
                      </Field>
                    </div>
                    <label className="flex items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        className="h-4 w-4"
                        checked={form.mandatory}
                        onChange={(e) => setForm({ ...form, mandatory: e.target.checked })}
                      />
                      {t('hr.mandatory')}
                    </label>
                  </SideForm>
                ) : undefined
              }
            >
              <TablePanel>
                <Table>
                  <THead>
                    <TR>
                      <TH>{t('common.title')}</TH>
                      <TH>{t('hr.category')}</TH>
                      <TH>{t('hr.hours')}</TH>
                      <TH>{t('common.status')}</TH>
                      {canManage ? <TH className="w-40" aria-label={t('common.actions')} /> : null}
                    </TR>
                  </THead>
                  <TBody>
                    {courses.map((c) => (
                      <TR key={c.id}>
                        <TD className="font-semibold">{c.title}</TD>
                        <TD>{c.category || '—'}</TD>
                        <TD>{c.hours != null ? Number(c.hours) : '—'}</TD>
                        <TD>
                          <span className="flex flex-wrap gap-1">
                            {c.mandatory ? <Badge tone="warning">{t('hr.mandatory')}</Badge> : null}
                            <Badge tone={c.isActive ? 'success' : 'muted'}>
                              {c.isActive ? t('hr.trainingPage.active') : t('hr.inactive')}
                            </Badge>
                          </span>
                        </TD>
                        {canManage ? (
                          <TD>
                            <RowEnd>
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => {
                                  setEditingId(c.id);
                                  setForm({
                                    title: c.title,
                                    category: c.category ?? '',
                                    provider: c.provider ?? '',
                                    hours: c.hours != null ? String(Number(c.hours)) : '',
                                    mandatory: c.mandatory,
                                  });
                                }}
                              >
                                {t('hr.change')}
                              </Button>
                              <RowMenu
                                label={t('common.actions')}
                                items={[
                                  {
                                    label: t('common.delete'),
                                    destructive: true,
                                    onSelect: () => void remove(c),
                                  },
                                ]}
                              />
                            </RowEnd>
                          </TD>
                        ) : null}
                      </TR>
                    ))}
                    {courses.length === 0 ? (
                      <TR>
                        <TD colSpan={canManage ? 5 : 4}>
                          <EmptyState title={t('hr.noCourses')} />
                        </TD>
                      </TR>
                    ) : null}
                  </TBody>
                </Table>
              </TablePanel>
            </WithSidePanel>
          </TabsContent>
          <TabsContent value="ending" className="school-tabpanel">
            <TablePanel>
              <Table>
                <THead>
                  <TR>
                    <TH>{t('hr.trainingPage.employee')}</TH>
                    <TH>{t('hr.trainingPage.course')}</TH>
                    <TH>{t('hr.trainingPage.ends')}</TH>
                  </TR>
                </THead>
                <TBody>
                  {expiring.map((r) => (
                    <TR key={r.id}>
                      <TD>
                        <PersonCell
                          initials={initialsOf(r.employee.firstNameEn, r.employee.lastNameEn)}
                          name={`${r.employee.firstNameEn} ${r.employee.lastNameEn}`}
                        />
                      </TD>
                      <TD>{r.course.title}</TD>
                      <TD className="whitespace-nowrap">{shortDate(r.expiresAt, locale)}</TD>
                    </TR>
                  ))}
                  {expiring.length === 0 ? (
                    <TR>
                      <TD colSpan={3}>
                        <EmptyState title={t('hr.trainingPage.noneEnding')} />
                      </TD>
                    </TR>
                  ) : null}
                </TBody>
              </Table>
            </TablePanel>
          </TabsContent>
        </Tabs>
      </div>
    </Shell>
  );
}
