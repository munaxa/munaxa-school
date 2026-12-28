'use client';

import { useEffect, useState } from 'react';
import { useI18n } from '@/components/i18n-provider';
import { useScrollLock } from '@/components/scroll-lock';
import { Button, Checkbox, Field, Input, Select, useToast } from '@munaxa/ui';
import { subjectsApi, type Subject } from '@/lib/scheduling';
import {
  employeesApi,
  EMPLOYEE_ENTRY_STATUSES,
  EMPLOYMENT_TYPES,
  MARITAL_STATUSES,
  type CreateEmployeeInput,
  type Department,
  type Employee,
  type Position,
} from '@/lib/people';
import { DateValue } from '@/components/calendar/calendar';

type FormState = {
  firstNameEn: string;
  lastNameEn: string;
  firstNameAr: string;
  lastNameAr: string;
  jobTitle: string;
  employeeNumber: string;
  nationalId: string;
  passportNumber: string;
  nationality: string;
  gender: string;
  dateOfBirth: string;
  maritalStatus: string;
  religion: string;
  personalEmail: string;
  personalPhone: string;
  employmentType: string;
  status: string;
  hireDate: string;
  probationEndDate: string;
  workingHoursPerWeek: string;
  departmentId: string;
  positionId: string;
  managerId: string;
  isTeacher: boolean;
  specialization: string;
  subjectIds: string[];
};

function initialForm(e?: Employee): FormState {
  return {
    firstNameEn: e?.firstNameEn ?? '',
    lastNameEn: e?.lastNameEn ?? '',
    firstNameAr: e?.firstNameAr ?? '',
    lastNameAr: e?.lastNameAr ?? '',
    jobTitle: e?.jobTitle ?? '',
    employeeNumber: e?.employeeNumber ?? '',
    nationalId: e?.nationalId ?? '',
    passportNumber: e?.passportNumber ?? '',
    nationality: e?.nationality ?? '',
    gender: e?.gender ?? '',
    dateOfBirth: (e?.dateOfBirth ?? '').slice(0, 10),
    maritalStatus: e?.maritalStatus ?? '',
    religion: e?.religion ?? '',
    personalEmail: e?.personalEmail ?? '',
    personalPhone: e?.personalPhone ?? '',
    employmentType: e?.employmentType ?? '',
    status: 'ACTIVE',
    hireDate: (e?.hireDate ?? '').slice(0, 10),
    probationEndDate: (e?.probationEndDate ?? '').slice(0, 10),
    workingHoursPerWeek: e?.workingHoursPerWeek != null ? String(e.workingHoursPerWeek) : '',
    departmentId: e?.departmentId ?? '',
    positionId: e?.positionId ?? '',
    managerId: e?.managerId ?? '',
    isTeacher: Boolean(e?.teacher),
    specialization: e?.teacher?.specialization ?? '',
    subjectIds: (e?.teacher?.subjects ?? []).map((s) => s.subject.id),
  };
}

/** Shared create/edit form for an employee. `employee` undefined ⇒ create. */
export function EmployeeEditor({
  employee,
  departments,
  positions,
  managers,
  onClose,
  onSaved,
}: {
  employee?: Employee;
  departments: Department[];
  positions: Position[];
  managers: Employee[];
  onClose: () => void;
  onSaved: (saved: Employee) => void;
}) {
  const { t } = useI18n();
  const toast = useToast();
  const isEdit = Boolean(employee);
  const [form, setForm] = useState<FormState>(() => initialForm(employee));
  const [busy, setBusy] = useState(false);
  // The subject catalogue the school already keeps for its timetable — a teacher instructs from
  // that list, never from a name typed twice.
  const [subjects, setSubjects] = useState<Subject[]>([]);

  useEffect(() => {
    void subjectsApi
      .list()
      .then(setSubjects)
      .catch(() => setSubjects([]));
  }, []);

  function set<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  /** Only send non-empty values; empty strings for optional fields are omitted. */
  function payload(): CreateEmployeeInput {
    const base: CreateEmployeeInput = {
      firstNameEn: form.firstNameEn.trim(),
      lastNameEn: form.lastNameEn.trim(),
      firstNameAr: form.firstNameAr.trim(),
      lastNameAr: form.lastNameAr.trim(),
      jobTitle: form.jobTitle.trim(),
    };
    const str = (value: string, apply: (v: string) => void) => {
      const v = value.trim();
      if (v) apply(v);
    };
    str(form.employeeNumber, (v) => (base.employeeNumber = v));
    str(form.nationalId, (v) => (base.nationalId = v));
    str(form.passportNumber, (v) => (base.passportNumber = v));
    str(form.nationality, (v) => (base.nationality = v));
    if (form.gender) base.gender = form.gender as NonNullable<CreateEmployeeInput['gender']>;
    str(form.dateOfBirth, (v) => (base.dateOfBirth = v));
    if (form.maritalStatus)
      base.maritalStatus = form.maritalStatus as NonNullable<CreateEmployeeInput['maritalStatus']>;
    str(form.religion, (v) => (base.religion = v));
    str(form.personalEmail, (v) => (base.personalEmail = v));
    str(form.personalPhone, (v) => (base.personalPhone = v));
    if (form.employmentType)
      base.employmentType = form.employmentType as NonNullable<
        CreateEmployeeInput['employmentType']
      >;
    str(form.hireDate, (v) => (base.hireDate = v));
    str(form.probationEndDate, (v) => (base.probationEndDate = v));
    str(form.workingHoursPerWeek, (v) => (base.workingHoursPerWeek = Number(v)));
    if (form.departmentId) base.departmentId = form.departmentId;
    if (form.positionId) base.positionId = form.positionId;
    if (form.managerId) base.managerId = form.managerId;
    // The teaching facet: sent on every save, so unticking the box closes it as plainly as
    // ticking it opens it. The subjects only mean anything while the box is ticked.
    base.isTeacher = form.isTeacher;
    if (form.isTeacher) {
      base.specialization = form.specialization.trim();
      base.subjectIds = form.subjectIds;
    }
    if (!isEdit && form.status)
      base.status = form.status as NonNullable<CreateEmployeeInput['status']>;
    return base;
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const data = payload();
      const saved = employee
        ? await employeesApi.update(employee.id, data)
        : await employeesApi.create(data);
      toast.success(isEdit ? t('hr.employeeSaved') : t('people.addEmployee'));
      onSaved(saved);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setBusy(false);
    }
  }

  const managerOptions = managers.filter((m) => m.id !== employee?.id);

  /*
   * A side panel, not a floating box (owner, 28 Dec 2026: the Edit employee pop-up "sucks when
   * scrolled"). The panel fills the screen height on the end side: its title and the Save / Cancel
   * buttons stay put and only the fields scroll, and the page behind it stays still.
   */
  useScrollLock();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-modal flex justify-end">
      <div className="absolute inset-0 bg-foreground/40" onClick={onClose} aria-hidden="true" />
      <form
        onSubmit={(e) => void submit(e)}
        className="school-sheet relative flex h-full w-full max-w-3xl flex-col bg-card shadow-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="employee-editor-title"
      >
        <div className="flex items-center justify-between border-b border-border px-6 py-4">
          <h2 id="employee-editor-title" className="font-display text-xl font-semibold">
            {isEdit ? t('hr.editEmployee') : t('people.addEmployee')}
          </h2>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onClose}
            aria-label={t('common.cancel')}
          >
            ✕
          </Button>
        </div>

        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain px-6 py-5">
          <Section title={t('hr.personalInfo')}>
            <Field label={t('common.firstNameEn')}>
              <Input
                value={form.firstNameEn}
                onChange={(e) => set('firstNameEn', e.target.value)}
                required
              />
            </Field>
            <Field label={t('common.lastNameEn')}>
              <Input
                value={form.lastNameEn}
                onChange={(e) => set('lastNameEn', e.target.value)}
                required
              />
            </Field>
            <Field label="الاسم (AR)">
              <Input
                dir="rtl"
                value={form.firstNameAr}
                onChange={(e) => set('firstNameAr', e.target.value)}
                required
              />
            </Field>
            <Field label="العائلة (AR)">
              <Input
                dir="rtl"
                value={form.lastNameAr}
                onChange={(e) => set('lastNameAr', e.target.value)}
                required
              />
            </Field>
            <Field label={t('people.gender')}>
              <Select value={form.gender} onChange={(e) => set('gender', e.target.value)}>
                <option value="">—</option>
                <option value="MALE">{t('people.male')}</option>
                <option value="FEMALE">{t('people.female')}</option>
              </Select>
            </Field>
            <Field label={t('hr.dob')}>
              <DateValue value={form.dateOfBirth} onChange={(value) => set('dateOfBirth', value)} />
            </Field>
            <Field label={t('people.nationalId')}>
              <Input value={form.nationalId} onChange={(e) => set('nationalId', e.target.value)} />
            </Field>
            <Field label={t('hr.passport')}>
              <Input
                value={form.passportNumber}
                onChange={(e) => set('passportNumber', e.target.value)}
              />
            </Field>
            <Field label={t('hr.nationality')}>
              <Input
                value={form.nationality}
                onChange={(e) => set('nationality', e.target.value)}
              />
            </Field>
            <Field label={t('hr.maritalStatus')}>
              <Select
                value={form.maritalStatus}
                onChange={(e) => set('maritalStatus', e.target.value)}
              >
                <option value="">—</option>
                {MARITAL_STATUSES.map((m) => (
                  <option key={m} value={m}>
                    {t(`hr.marital.${m}`)}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={t('hr.religion')}>
              <Input value={form.religion} onChange={(e) => set('religion', e.target.value)} />
            </Field>
            <Field label={t('hr.personalEmail')}>
              <Input
                type="email"
                dir="ltr"
                value={form.personalEmail}
                onChange={(e) => set('personalEmail', e.target.value)}
              />
            </Field>
            <Field label={t('hr.personalPhone')}>
              <Input
                dir="ltr"
                value={form.personalPhone}
                onChange={(e) => set('personalPhone', e.target.value)}
              />
            </Field>
          </Section>

          <Section title={t('hr.employmentDetails')}>
            <Field label={t('people.jobTitle')}>
              <Input
                value={form.jobTitle}
                onChange={(e) => set('jobTitle', e.target.value)}
                required
              />
            </Field>
            {/* Issued by the school, not typed at the form: a new hire gets the next number in
                the sequence. It stays editable afterwards, so a number carried over from an older
                system can still be corrected. */}
            <Field label={t('people.employeeNumber')}>
              {isEdit ? (
                <Input
                  value={form.employeeNumber}
                  onChange={(e) => set('employeeNumber', e.target.value)}
                />
              ) : (
                <Input value={t('hr.employeeNumberAuto')} readOnly />
              )}
            </Field>
            <Field label={t('hr.employmentType')}>
              <Select
                value={form.employmentType}
                onChange={(e) => set('employmentType', e.target.value)}
              >
                <option value="">—</option>
                {EMPLOYMENT_TYPES.map((ty) => (
                  <option key={ty} value={ty}>
                    {t(`hr.type.${ty}`)}
                  </option>
                ))}
              </Select>
            </Field>
            {!isEdit ? (
              <Field label={t('common.status')}>
                <Select value={form.status} onChange={(e) => set('status', e.target.value)}>
                  {EMPLOYEE_ENTRY_STATUSES.map((s) => (
                    <option key={s} value={s}>
                      {t(`hr.status.${s}`)}
                    </option>
                  ))}
                </Select>
              </Field>
            ) : null}
            <Field label={t('hr.hireDate')}>
              <DateValue value={form.hireDate} onChange={(value) => set('hireDate', value)} />
            </Field>
            <Field label={t('hr.probationEnd')}>
              <DateValue
                value={form.probationEndDate}
                onChange={(value) => set('probationEndDate', value)}
              />
            </Field>
            <Field label={t('hr.workingHours')}>
              <Input
                type="number"
                dir="ltr"
                min={0}
                max={168}
                step={0.5}
                value={form.workingHoursPerWeek}
                onChange={(e) => set('workingHoursPerWeek', e.target.value)}
              />
            </Field>
          </Section>

          <Section title={t('hr.orgPlacement')}>
            <Field label={t('people.department')}>
              <Select
                value={form.departmentId}
                onChange={(e) => set('departmentId', e.target.value)}
              >
                <option value="">{t('hr.unassigned')}</option>
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={t('hr.position')}>
              <Select value={form.positionId} onChange={(e) => set('positionId', e.target.value)}>
                <option value="">{t('hr.unassigned')}</option>
                {positions.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.title}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={t('hr.manager')}>
              <Select value={form.managerId} onChange={(e) => set('managerId', e.target.value)}>
                <option value="">{t('hr.unassigned')}</option>
                {managerOptions.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.firstNameEn} {m.lastNameEn}
                  </option>
                ))}
              </Select>
            </Field>
          </Section>

          {/*
            Teaching is a facet of employment, so it is decided here, on the person — this box is
            the only thing that puts someone on the Teachers tab and in the timetable's teacher
            picker, and the subjects say which lessons they can be given.
          */}
          <fieldset className="space-y-3">
            <legend className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              {t('hr.teaching')}
            </legend>
            <Checkbox
              checked={form.isTeacher}
              onChange={(e) => set('isTeacher', e.target.checked)}
              label={t('hr.isTeacher')}
            />
            {/* Walkthrough M-5: the employee record and the sign-in are separate on purpose. */}
            <p className="text-xs text-muted-foreground">{t('hr.appAccessHint')}</p>
            {form.isTeacher ? (
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label={t('people.specialization')}>
                  <Input
                    value={form.specialization}
                    placeholder={t('hr.specializationPlaceholder')}
                    onChange={(e) => set('specialization', e.target.value)}
                  />
                </Field>
                <Field label={t('people.subjectsTaught')} className="sm:col-span-2">
                  {subjects.length === 0 ? (
                    <p className="text-xs text-muted-foreground">{t('hr.noSubjectsYet')}</p>
                  ) : (
                    <div className="flex flex-wrap gap-x-4 gap-y-2">
                      {subjects.map((subject) => (
                        <Checkbox
                          key={subject.id}
                          checked={form.subjectIds.includes(subject.id)}
                          onChange={(e) =>
                            set(
                              'subjectIds',
                              e.target.checked
                                ? [...form.subjectIds, subject.id]
                                : form.subjectIds.filter((id) => id !== subject.id),
                            )
                          }
                          label={
                            <span className="inline-flex items-center gap-1.5">
                              <span
                                className="h-2 w-2 rounded-full"
                                style={{ background: subject.colorHex }}
                                aria-hidden="true"
                              />
                              {subject.nameEn}
                            </span>
                          }
                        />
                      ))}
                    </div>
                  )}
                </Field>
              </div>
            ) : null}
          </fieldset>
        </div>

        <div className="flex justify-end gap-2 border-t border-border px-6 py-4">
          <Button type="button" variant="outline" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" disabled={busy}>
            {busy ? t('common.saving') : t('common.saveChanges')}
          </Button>
        </div>
      </form>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <fieldset className="space-y-2">
      <legend className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
        {title}
      </legend>
      <div className="grid gap-3 sm:grid-cols-2">{children}</div>
    </fieldset>
  );
}
