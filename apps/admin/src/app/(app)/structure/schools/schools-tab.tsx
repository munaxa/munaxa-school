'use client';

import { useCallback, useEffect, useState } from 'react';
import { useI18n } from '@/components/i18n-provider';
import { useConfirm } from '@/components/confirm';
import { RowEnd, RowMenu } from '@/components/table-parts';
import { schoolsApi, campusesApi, type School, type Campus } from '@/lib/structure';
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
  cn,
  useToast,
} from '@munaxa/ui';

/**
 * The Schools tab of School setup: the schools, and the campuses of the one picked at the top of
 * the page. Adding sits in a side panel; every Delete asks first.
 */
export function SchoolsTab({
  schools,
  schoolId,
  onPick,
  onChanged,
}: {
  schools: School[];
  schoolId: string;
  onPick: (id: string) => void;
  onChanged: () => void;
}) {
  const { t, locale } = useI18n();
  const confirm = useConfirm();
  const toast = useToast();
  const [campuses, setCampuses] = useState<Campus[]>([]);
  const school = schools.find((s) => s.id === schoolId) ?? null;
  const name = (x: { nameEn: string; nameAr: string }) => (locale === 'ar' ? x.nameAr : x.nameEn);
  const other = (x: { nameEn: string; nameAr: string }) => (locale === 'ar' ? x.nameEn : x.nameAr);

  const loadCampuses = useCallback(async () => {
    if (!schoolId) return setCampuses([]);
    try {
      setCampuses(await campusesApi.list(schoolId));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to load campuses');
    }
  }, [schoolId, toast]);

  useEffect(() => {
    void loadCampuses();
  }, [loadCampuses]);

  async function removeSchool(s: School) {
    if (!(await confirm())) return;
    try {
      await schoolsApi.remove(s.id);
      onChanged();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Delete failed');
    }
  }

  async function removeCampus(c: Campus) {
    if (!(await confirm())) return;
    try {
      await campusesApi.remove(c.id);
      await loadCampuses();
      onChanged();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Delete failed');
    }
  }

  return (
    <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_22rem]">
      <div className="space-y-5">
        <div className="school-panel p-3">
          <Table>
            <THead>
              <TR>
                <TH>{t('structure.school')}</TH>
                <TH className="w-40" aria-label={t('common.actions')} />
              </TR>
            </THead>
            <TBody>
              {schools.map((s) => (
                <TR key={s.id} className={cn(s.id === schoolId && 'bg-primary/5')}>
                  <TD>
                    <span className="flex flex-col">
                      <span className="font-semibold">{name(s)}</span>
                      <span className="text-muted-foreground text-xs">
                        <bdi>{other(s)}</bdi>
                      </span>
                    </span>
                  </TD>
                  <TD>
                    <RowEnd>
                      {s.id === schoolId ? null : (
                        <Button variant="outline" size="sm" onClick={() => onPick(s.id)}>
                          {t('schoolSetup.campusesButton')}
                        </Button>
                      )}
                      <RowMenu
                        label={t('common.actions')}
                        items={[
                          {
                            label: t('common.delete'),
                            destructive: true,
                            onSelect: () => void removeSchool(s),
                          },
                        ]}
                      />
                    </RowEnd>
                  </TD>
                </TR>
              ))}
              {schools.length === 0 ? (
                <TR>
                  <TD colSpan={2}>
                    <EmptyState title={t('structure.noSchools')} />
                  </TD>
                </TR>
              ) : null}
            </TBody>
          </Table>
        </div>

        {school ? (
          <div className="space-y-2">
            <h3 className="text-lg font-semibold">
              {t('schoolSetup.campusesOf').replace('{school}', name(school))}
            </h3>
            <div className="school-panel p-3">
              <Table>
                <THead>
                  <TR>
                    <TH>{t('structure.campus')}</TH>
                    <TH className="w-12" aria-label={t('common.actions')} />
                  </TR>
                </THead>
                <TBody>
                  {campuses.map((c) => (
                    <TR key={c.id}>
                      <TD>
                        <span className="flex items-center gap-2">
                          <span className="flex flex-col">
                            <span className="font-semibold">{name(c)}</span>
                            <span className="text-muted-foreground text-xs">
                              <bdi>{other(c)}</bdi>
                            </span>
                          </span>
                          {c.isMain ? <Badge tone="success">{t('schoolSetup.main')}</Badge> : null}
                        </span>
                      </TD>
                      <TD className="text-end">
                        <RowMenu
                          label={t('common.actions')}
                          items={[
                            {
                              label: t('common.delete'),
                              destructive: true,
                              onSelect: () => void removeCampus(c),
                            },
                          ]}
                        />
                      </TD>
                    </TR>
                  ))}
                  {campuses.length === 0 ? (
                    <TR>
                      <TD colSpan={2}>
                        <EmptyState title={t('structure.noCampuses')} />
                      </TD>
                    </TR>
                  ) : null}
                </TBody>
              </Table>
            </div>
          </div>
        ) : null}
      </div>

      <div className="space-y-5 lg:sticky lg:top-4">
        <NameForm
          title={t('schoolSetup.addSchool')}
          submitLabel={t('structure.addSchool')}
          onSubmit={async (nameEn, nameAr) => {
            await schoolsApi.create({ nameEn, nameAr });
            onChanged();
          }}
        />
        {school ? (
          <NameForm
            title={t('schoolSetup.addCampusTo').replace('{school}', name(school))}
            submitLabel={t('structure.addCampus')}
            onSubmit={async (nameEn, nameAr) => {
              await campusesApi.create({ schoolId: school.id, nameEn, nameAr });
              await loadCampuses();
              onChanged();
            }}
          />
        ) : null}
      </div>
    </div>
  );
}

/** A side panel form for an English and an Arabic name. */
function NameForm({
  title,
  submitLabel,
  onSubmit,
}: {
  title: string;
  submitLabel: string;
  onSubmit: (nameEn: string, nameAr: string) => Promise<void>;
}) {
  const { t } = useI18n();
  const toast = useToast();
  const [nameEn, setNameEn] = useState('');
  const [nameAr, setNameAr] = useState('');

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    try {
      await onSubmit(nameEn, nameAr);
      setNameEn('');
      setNameAr('');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Create failed');
    }
  }

  return (
    <form onSubmit={(e) => void submit(e)} className="school-panel space-y-3 p-5">
      <h3 className="text-lg font-semibold">{title}</h3>
      <Field label={t('structure.nameEn')}>
        <Input value={nameEn} onChange={(e) => setNameEn(e.target.value)} required />
      </Field>
      <Field label={t('structure.nameAr')}>
        <Input value={nameAr} onChange={(e) => setNameAr(e.target.value)} required dir="rtl" />
      </Field>
      <div className="flex gap-2">
        <Button type="submit" className="flex-1">
          {submitLabel}
        </Button>
        <Button
          type="button"
          variant="outline"
          onClick={() => {
            setNameEn('');
            setNameAr('');
          }}
        >
          {t('common.cancel')}
        </Button>
      </div>
    </form>
  );
}
