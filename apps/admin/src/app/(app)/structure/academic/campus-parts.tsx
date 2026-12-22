'use client';

import { Fragment, useCallback, useEffect, useState } from 'react';
import { classroomLabel } from '@school/domain';
import { useI18n } from '@/components/i18n-provider';
import { useConfirm } from '@/components/confirm';
import { RowEnd, RowMenu } from '@/components/table-parts';
import {
  Button,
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
import {
  classroomsApi,
  gradesApi,
  sectionsApi,
  type Classroom,
  type Grade,
  type Section,
  STANDARD_GRADES,
} from '@/lib/structure';

/**
 * The Grades and classes tab and the Rooms tab of School setup (owner, 22 Dec 2026: one page with
 * folder tabs, tables in the common look and the form in a side panel). The school and campus are
 * picked once at the top of the page.
 */

function useError() {
  const toast = useToast();
  return (e: unknown, fallback: string) => toast.error(e instanceof Error ? e.message : fallback);
}

function useRooms(campusId: string) {
  const onErr = useError();
  const [rooms, setRooms] = useState<Classroom[]>([]);
  const load = useCallback(() => {
    classroomsApi
      .list(campusId)
      .then(setRooms)
      .catch((e) => onErr(e, 'Failed to load rooms'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [campusId]);
  useEffect(() => load(), [load]);
  return { rooms, reload: load };
}

/** A side panel with a title, beside the table. */
function SidePanel({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <aside className="school-panel h-fit space-y-4 p-5 lg:sticky lg:top-4">
      <h3 className="text-lg font-semibold">{title}</h3>
      {children}
    </aside>
  );
}

// --------------------------------------------------------------------------- Grades + classes

export function GradesTab({ campusId }: { campusId: string }) {
  const onErr = useError();
  const toast = useToast();
  const { t, locale } = useI18n();
  const confirm = useConfirm();
  const { rooms } = useRooms(campusId);
  const [grades, setGrades] = useState<Grade[]>([]);
  const [classes, setClasses] = useState<Record<string, Section[]>>({});
  const [form, setForm] = useState({ nameEn: '', nameAr: '', level: '' });
  const [openGrade, setOpenGrade] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [rename, setRename] = useState({ nameEn: '', nameAr: '' });
  const [busy, setBusy] = useState(false);

  const loadClasses = useCallback((list: Grade[]) => {
    void Promise.all(
      list.map((g) =>
        sectionsApi
          .list(g.id)
          .then((s) => [g.id, s] as const)
          .catch(() => [g.id, [] as Section[]] as const),
      ),
    ).then((pairs) => setClasses(Object.fromEntries(pairs)));
  }, []);

  const load = useCallback(() => {
    gradesApi
      .list(campusId)
      .then((list) => {
        const sorted = [...list].sort((a, b) => a.level - b.level);
        setGrades(sorted);
        loadClasses(sorted);
      })
      .catch((e) => onErr(e, 'Failed to load grades'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [campusId, loadClasses]);

  useEffect(() => load(), [load]);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    try {
      await gradesApi.create({
        campusId,
        nameEn: form.nameEn,
        nameAr: form.nameAr,
        level: Number(form.level) || 0,
      });
      setForm({ nameEn: '', nameAr: '', level: '' });
      toast.success('Grade added');
      load();
    } catch (e) {
      onErr(e, 'Create failed');
    }
  }

  /** Add every standard grade the campus does not have yet (walkthrough M-7). */
  async function addStandard() {
    const levels = new Set(grades.map((g) => g.level));
    const missing = STANDARD_GRADES.filter((g) => !levels.has(g.level));
    setBusy(true);
    try {
      for (const g of missing) await gradesApi.create({ campusId, ...g });
      toast.success(t('structure.standardGradesAdded'));
      load();
    } catch (e) {
      onErr(e, 'Create failed');
      load();
    } finally {
      setBusy(false);
    }
  }

  async function saveRename(id: string) {
    try {
      await gradesApi.update(id, { nameEn: rename.nameEn, nameAr: rename.nameAr });
      setRenaming(null);
      load();
    } catch (e) {
      onErr(e, 'Rename failed');
    }
  }

  async function remove(id: string) {
    if (!(await confirm())) return;
    try {
      await gradesApi.remove(id);
      load();
    } catch (e) {
      onErr(e, 'Delete failed');
    }
  }

  return (
    <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_22rem]">
      <div className="school-panel p-3">
        <Table>
          <THead>
            <TR>
              <TH className="w-20">{t('structure.level')}</TH>
              <TH>{t('structure.grade')}</TH>
              <TH>{t('schoolSetup.classes')}</TH>
              <TH>{t('schoolSetup.classCount')}</TH>
              <TH className="w-40" aria-label={t('common.actions')} />
            </TR>
          </THead>
          <TBody>
            {grades.map((g) => {
              const list = classes[g.id];
              return (
                <Fragment key={g.id}>
                  <TR>
                    <TD>{g.level}</TD>
                    <TD>
                      {renaming === g.id ? (
                        <span className="flex flex-wrap items-center gap-2">
                          <Input
                            className="h-8 w-36"
                            aria-label={t('structure.nameEn')}
                            value={rename.nameEn}
                            onChange={(e) => setRename({ ...rename, nameEn: e.target.value })}
                          />
                          <Input
                            className="h-8 w-36"
                            dir="rtl"
                            aria-label={t('structure.nameAr')}
                            value={rename.nameAr}
                            onChange={(e) => setRename({ ...rename, nameAr: e.target.value })}
                          />
                          <Button
                            size="sm"
                            disabled={!rename.nameEn.trim() || !rename.nameAr.trim()}
                            onClick={() => void saveRename(g.id)}
                          >
                            {t('common.save')}
                          </Button>
                          <Button variant="outline" size="sm" onClick={() => setRenaming(null)}>
                            {t('common.cancel')}
                          </Button>
                        </span>
                      ) : (
                        <span className="flex flex-col">
                          <span className="font-semibold">
                            {locale === 'ar' ? g.nameAr : g.nameEn}
                          </span>
                          <span className="text-muted-foreground text-xs">
                            <bdi>{locale === 'ar' ? g.nameEn : g.nameAr}</bdi>
                          </span>
                        </span>
                      )}
                    </TD>
                    <TD>{list ? list.map((s) => s.name).join(', ') || '—' : ''}</TD>
                    <TD>{list ? list.length : ''}</TD>
                    <TD>
                      <RowEnd>
                        <Button
                          variant="outline"
                          size="sm"
                          aria-expanded={openGrade === g.id}
                          onClick={() => setOpenGrade(openGrade === g.id ? null : g.id)}
                        >
                          {openGrade === g.id
                            ? t('schoolSetup.hideClasses')
                            : t('schoolSetup.showClasses')}
                        </Button>
                        <RowMenu
                          label={t('common.actions')}
                          items={[
                            {
                              label: t('structure.rename'),
                              onSelect: () => {
                                setRenaming(g.id);
                                setRename({ nameEn: g.nameEn, nameAr: g.nameAr });
                              },
                            },
                            {
                              label: t('common.delete'),
                              destructive: true,
                              onSelect: () => void remove(g.id),
                            },
                          ]}
                        />
                      </RowEnd>
                    </TD>
                  </TR>
                  {openGrade === g.id ? (
                    <TR>
                      <TD colSpan={5}>
                        <Classrooms
                          gradeId={g.id}
                          rooms={rooms}
                          onChanged={() => loadClasses(grades)}
                        />
                      </TD>
                    </TR>
                  ) : null}
                </Fragment>
              );
            })}
            {grades.length === 0 ? (
              <TR>
                <TD colSpan={5}>
                  <EmptyState title={t('structure.noGrades')} />
                </TD>
              </TR>
            ) : null}
          </TBody>
        </Table>
      </div>

      <SidePanel title={t('schoolSetup.addGrade')}>
        <form onSubmit={(e) => void create(e)} className="space-y-3">
          <Field label={t('structure.nameEn')}>
            <Input
              value={form.nameEn}
              onChange={(e) => setForm({ ...form, nameEn: e.target.value })}
              required
            />
          </Field>
          <Field label={t('structure.nameAr')}>
            <Input
              value={form.nameAr}
              onChange={(e) => setForm({ ...form, nameAr: e.target.value })}
              required
              dir="rtl"
            />
          </Field>
          <Field label={t('structure.level')}>
            <Input
              type="number"
              value={form.level}
              onChange={(e) => setForm({ ...form, level: e.target.value })}
              required
            />
          </Field>
          <div className="flex gap-2">
            <Button type="submit" className="flex-1">
              {t('common.add')}
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => setForm({ nameEn: '', nameAr: '', level: '' })}
            >
              {t('common.cancel')}
            </Button>
          </div>
        </form>
        <div className="border-border space-y-2 border-t pt-4">
          <Button
            variant="outline"
            className="w-full"
            disabled={busy}
            onClick={() => void addStandard()}
          >
            {t('structure.addStandardGrades')}
          </Button>
          <p className="text-muted-foreground text-sm">{t('structure.addStandardGradesHint')}</p>
        </div>
      </SidePanel>
    </div>
  );
}

/**
 * The classes of one grade. A class *is* the grade + section pair ("Grade 6 · B"): students stay
 * in it and teachers come to them. The room is only the space it occupies, and is optional.
 */
function Classrooms({
  gradeId,
  rooms,
  onChanged,
}: {
  gradeId: string;
  rooms: Classroom[];
  onChanged: () => void;
}) {
  const onErr = useError();
  const toast = useToast();
  const { t, locale } = useI18n();
  const confirm = useConfirm();
  const [classrooms, setClassrooms] = useState<Section[]>([]);
  const [form, setForm] = useState({ name: '', classroomId: '', capacity: '' });

  const load = useCallback(() => {
    sectionsApi
      .list(gradeId)
      .then(setClassrooms)
      .catch((e) => onErr(e, 'Failed to load classrooms'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gradeId]);

  useEffect(() => load(), [load]);

  function changed() {
    load();
    onChanged();
  }

  async function create(e: React.FormEvent) {
    e.preventDefault();
    try {
      const payload: { gradeId: string; name: string; classroomId?: string; capacity?: number } = {
        gradeId,
        name: form.name,
      };
      if (form.classroomId) payload.classroomId = form.classroomId;
      if (form.capacity) payload.capacity = Number(form.capacity);
      await sectionsApi.create(payload);
      setForm({ name: '', classroomId: '', capacity: '' });
      changed();
    } catch (e) {
      onErr(e, 'Create failed');
    }
  }

  /** Assigning (or clearing) the room a class sits in, saved on change. */
  async function assignRoom(id: string, classroomId: string) {
    try {
      await sectionsApi.update(id, { classroomId: classroomId || null });
      toast.success(t('structure.classroomUpdated'));
      load();
    } catch (e) {
      onErr(e, 'Update failed');
    }
  }

  async function remove(id: string) {
    if (!(await confirm())) return;
    try {
      await sectionsApi.remove(id);
      changed();
    } catch (e) {
      onErr(e, 'Delete failed');
    }
  }

  return (
    <div className="bg-background/60 space-y-3 rounded-xl p-3">
      <p className="text-muted-foreground text-sm">{t('structure.classroomHint')}</p>
      <ul className="divide-border divide-y">
        {classrooms.map((c) => (
          <li key={c.id} className="flex flex-wrap items-center gap-3 py-2">
            <span className="min-w-[8rem] font-semibold">{classroomLabel(c, locale)}</span>
            <Select
              className="h-9 w-40"
              value={c.classroomId ?? ''}
              onChange={(e) => void assignRoom(c.id, e.target.value)}
              aria-label={`${t('structure.room')}: ${classroomLabel(c, locale)}`}
            >
              <option value="">{t('structure.noRoom')}</option>
              {rooms.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </Select>
            <span className="text-muted-foreground text-sm">
              {t('structure.capacity')}: {c.capacity ?? '—'}
            </span>
            <span className="ms-auto">
              <RowMenu
                label={t('common.actions')}
                items={[
                  {
                    label: t('common.delete'),
                    destructive: true,
                    onSelect: () => void remove(c.id),
                  },
                ]}
              />
            </span>
          </li>
        ))}
        {classrooms.length === 0 ? (
          <li className="text-muted-foreground py-2 text-sm">{t('structure.noClassrooms')}</li>
        ) : null}
      </ul>
      <form onSubmit={(e) => void create(e)} className="flex flex-wrap items-end gap-2">
        <Field label={t('structure.classroomPlaceholder')} className="flex flex-col gap-1.5">
          <Input
            className="w-36"
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
            required
          />
        </Field>
        <Field label={t('structure.room')} className="flex flex-col gap-1.5">
          <Select
            className="w-40"
            value={form.classroomId}
            onChange={(e) => setForm({ ...form, classroomId: e.target.value })}
          >
            <option value="">{t('structure.noRoom')}</option>
            {rooms.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t('structure.capacity')} className="flex flex-col gap-1.5">
          <Input
            className="w-24"
            type="number"
            value={form.capacity}
            onChange={(e) => setForm({ ...form, capacity: e.target.value })}
          />
        </Field>
        <Button type="submit">{t('structure.addClassroom')}</Button>
      </form>
    </div>
  );
}

// --------------------------------------------------------------------------- Rooms

/** The physical rooms on the campus. A class may be given one to record where it sits. */
export function RoomsTab({ campusId }: { campusId: string }) {
  const onErr = useError();
  const toast = useToast();
  const { t } = useI18n();
  const confirm = useConfirm();
  const { rooms, reload } = useRooms(campusId);
  const empty = { name: '', capacity: '', building: '', floor: '' };
  const [form, setForm] = useState(empty);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    try {
      const payload: {
        campusId: string;
        name: string;
        capacity?: number;
        building?: string;
        floor?: string;
      } = { campusId, name: form.name };
      if (form.capacity) payload.capacity = Number(form.capacity);
      if (form.building) payload.building = form.building;
      if (form.floor) payload.floor = form.floor;
      await classroomsApi.create(payload);
      setForm(empty);
      toast.success('Room added');
      reload();
    } catch (e) {
      onErr(e, 'Create failed');
    }
  }

  async function remove(id: string) {
    if (!(await confirm())) return;
    try {
      await classroomsApi.remove(id);
      reload();
    } catch (e) {
      onErr(e, 'Delete failed');
    }
  }

  return (
    <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_22rem]">
      <div className="space-y-3">
        <p className="text-muted-foreground text-sm">{t('structure.roomsHint')}</p>
        <div className="school-panel p-3">
          <Table>
            <THead>
              <TR>
                <TH>{t('structure.name')}</TH>
                <TH>{t('structure.building')}</TH>
                <TH>{t('structure.floor')}</TH>
                <TH>{t('structure.capacity')}</TH>
                <TH className="w-12" aria-label={t('common.actions')} />
              </TR>
            </THead>
            <TBody>
              {rooms.map((r) => (
                <TR key={r.id}>
                  <TD className="font-semibold">{r.name}</TD>
                  <TD>{r.building || '—'}</TD>
                  <TD>{r.floor || '—'}</TD>
                  <TD>{r.capacity ?? '—'}</TD>
                  <TD className="text-end">
                    <RowMenu
                      label={t('common.actions')}
                      items={[
                        {
                          label: t('common.delete'),
                          destructive: true,
                          onSelect: () => void remove(r.id),
                        },
                      ]}
                    />
                  </TD>
                </TR>
              ))}
              {rooms.length === 0 ? (
                <TR>
                  <TD colSpan={5}>
                    <EmptyState title={t('structure.noRooms')} />
                  </TD>
                </TR>
              ) : null}
            </TBody>
          </Table>
        </div>
      </div>

      <SidePanel title={t('schoolSetup.addRoom')}>
        <form onSubmit={(e) => void create(e)} className="space-y-3">
          <Field label={t('structure.name')}>
            <Input
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              required
            />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label={t('structure.building')}>
              <Input
                value={form.building}
                onChange={(e) => setForm({ ...form, building: e.target.value })}
              />
            </Field>
            <Field label={t('structure.floor')}>
              <Input
                value={form.floor}
                onChange={(e) => setForm({ ...form, floor: e.target.value })}
              />
            </Field>
          </div>
          <Field label={t('structure.capacity')}>
            <Input
              type="number"
              value={form.capacity}
              onChange={(e) => setForm({ ...form, capacity: e.target.value })}
            />
          </Field>
          <div className="flex gap-2">
            <Button type="submit" className="flex-1">
              {t('common.add')}
            </Button>
            <Button type="button" variant="outline" onClick={() => setForm(empty)}>
              {t('common.cancel')}
            </Button>
          </div>
        </form>
      </SidePanel>
    </div>
  );
}
