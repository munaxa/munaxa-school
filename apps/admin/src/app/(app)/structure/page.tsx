'use client';

import { Suspense, useCallback, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Field, Select, Tabs, TabsContent, TabsList, TabsTrigger, useToast } from '@munaxa/ui';
import { Shell } from '@/components/shell';
import { useI18n } from '@/components/i18n-provider';
import { campusesApi, schoolsApi, type Campus, type School } from '@/lib/structure';
import { SchoolsTab } from './schools/schools-tab';
import { GradesTab, RoomsTab } from './academic/campus-parts';
import { YearWorkspace } from './academic-year/year-workspace';
import { SubjectsCatalogue } from '../timetable/subjects/subjects-catalogue';

/**
 * School setup (owner, 22 Dec 2026): one page with folder tabs for the schools, grades and
 * classes, rooms, academic years and subjects. The school and campus are picked once at the top.
 */
const TABS = ['schools', 'grades', 'rooms', 'years', 'subjects'] as const;
type Tab = (typeof TABS)[number];

export default function SchoolSetupPage() {
  return (
    <Shell>
      <Suspense fallback={null}>
        <SchoolSetup />
      </Suspense>
    </Shell>
  );
}

function SchoolSetup() {
  const { t, locale } = useI18n();
  const toast = useToast();
  const router = useRouter();
  const params = useSearchParams();
  const asked = params.get('tab');
  const tab: Tab = TABS.includes(asked as Tab) ? (asked as Tab) : 'grades';

  const [schools, setSchools] = useState<School[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [schoolId, setSchoolId] = useState('');
  const [campuses, setCampuses] = useState<Campus[]>([]);
  const [campusId, setCampusId] = useState('');

  const loadSchools = useCallback(() => {
    schoolsApi
      .list()
      .then((list) => {
        setSchools(list);
        setLoaded(true);
        // Most customers have one school: do not make them choose it (M-6).
        setSchoolId((cur) => (cur && list.some((s) => s.id === cur) ? cur : (list[0]?.id ?? '')));
      })
      .catch((e) => toast.error(e instanceof Error ? e.message : 'Failed to load schools'));
  }, [toast]);

  useEffect(() => loadSchools(), [loadSchools]);

  const loadCampuses = useCallback(() => {
    if (!schoolId) {
      setCampuses([]);
      setCampusId('');
      return;
    }
    campusesApi
      .list(schoolId)
      .then((cs) => {
        setCampuses(cs);
        setCampusId((cur) => {
          if (cur && cs.some((c) => c.id === cur)) return cur;
          const main = cs.find((c) => c.isMain) ?? cs[0];
          return main?.id ?? '';
        });
      })
      .catch((e) => toast.error(e instanceof Error ? e.message : 'Failed to load campuses'));
  }, [schoolId, toast]);

  useEffect(() => loadCampuses(), [loadCampuses]);

  function openTab(next: string) {
    router.replace(`/structure?tab=${next}`, { scroll: false });
  }

  const needCampus = (
    <p className="text-muted-foreground py-10 text-center text-sm">
      {loaded && schools.length === 0
        ? t('schoolSetup.addSchoolFirst')
        : t('schoolSetup.pickCampus')}
    </p>
  );

  return (
    <div className="w-full space-y-6">
      <header>
        <h1 className="font-display text-2xl font-semibold">{t('schoolSetup.title')}</h1>
        <p className="text-muted-foreground text-sm">{t('schoolSetup.subtitle')}</p>
      </header>

      <div className="school-bar flex flex-wrap items-end gap-4 p-4">
        <Field label={t('structure.school')} className="w-64">
          <Select value={schoolId} onChange={(e) => setSchoolId(e.target.value)}>
            {schools.length === 0 ? <option value="">{t('structure.selectSchool')}</option> : null}
            {schools.map((s) => (
              <option key={s.id} value={s.id}>
                {locale === 'ar' ? s.nameAr : s.nameEn}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t('structure.campus')} className="w-64">
          <Select
            value={campusId}
            onChange={(e) => setCampusId(e.target.value)}
            disabled={!schoolId}
          >
            {campuses.length === 0 ? <option value="">{t('structure.selectCampus')}</option> : null}
            {campuses.map((c) => (
              <option key={c.id} value={c.id}>
                {locale === 'ar' ? c.nameAr : c.nameEn}
              </option>
            ))}
          </Select>
        </Field>
      </div>

      <Tabs value={tab} onValueChange={openTab} className="school-tabs">
        <TabsList>
          <TabsTrigger value="schools">{t('schoolSetup.tab.schools')}</TabsTrigger>
          <TabsTrigger value="grades">{t('schoolSetup.tab.grades')}</TabsTrigger>
          <TabsTrigger value="rooms">{t('schoolSetup.tab.rooms')}</TabsTrigger>
          <TabsTrigger value="years">{t('schoolSetup.tab.years')}</TabsTrigger>
          <TabsTrigger value="subjects">{t('schoolSetup.tab.subjects')}</TabsTrigger>
        </TabsList>
        <TabsContent value="schools" className="school-tabpanel">
          <SchoolsTab
            schools={schools}
            schoolId={schoolId}
            onPick={setSchoolId}
            onChanged={() => {
              loadSchools();
              loadCampuses();
            }}
          />
        </TabsContent>
        <TabsContent value="grades" className="school-tabpanel">
          {campusId ? <GradesTab key={campusId} campusId={campusId} /> : needCampus}
        </TabsContent>
        <TabsContent value="rooms" className="school-tabpanel">
          {campusId ? <RoomsTab key={campusId} campusId={campusId} /> : needCampus}
        </TabsContent>
        <TabsContent value="years" className="school-tabpanel">
          {campusId ? <YearWorkspace key={campusId} campusId={campusId} /> : needCampus}
        </TabsContent>
        <TabsContent value="subjects" className="school-tabpanel">
          <SubjectsCatalogue embedded />
        </TabsContent>
      </Tabs>
    </div>
  );
}
