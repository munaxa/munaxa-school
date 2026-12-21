'use client';

import { useState } from 'react';
import { Shell } from '@/components/shell';
import { Button, PageHeader, Tabs, TabsContent, TabsList, TabsTrigger } from '@munaxa/ui';
import { useI18n } from '@/components/i18n-provider';
import { HomeworkTab } from './homework-tab';
import { GradesTab, ImportGradesDialog } from './grades-tab';
import { BehaviourTab } from './behaviour-tab';

/**
 * Academics: homework, grades and behaviour as three tabs (owner, 21 Dec 2026: redesign like Work;
 * mockups designs/2026-12-21-school-attendance-academics). The grade import that used to be a
 * text box on the page waits behind "Import grades".
 */
export default function AcademicsPage() {
  const { t } = useI18n();
  const [tab, setTab] = useState('homework');
  const [importing, setImporting] = useState(false);
  return (
    <Shell>
      <div className="mx-auto max-w-6xl space-y-6">
        <PageHeader
          title={t('nav.academics')}
          description={t('academics.pageHint')}
          actions={
            <Button variant="outline" onClick={() => setImporting(true)}>
              {t('academics.importGrades')}
            </Button>
          }
        />
        <Tabs value={tab} onValueChange={setTab} className="school-tabs">
          <TabsList>
            <TabsTrigger value="homework">{t('academics.homework')}</TabsTrigger>
            <TabsTrigger value="grades">{t('academics.grades')}</TabsTrigger>
            <TabsTrigger value="behaviour">{t('academics.behavior')}</TabsTrigger>
          </TabsList>
          <TabsContent value="homework" className="school-tabpanel">
            <HomeworkTab />
          </TabsContent>
          <TabsContent value="grades" className="school-tabpanel">
            <GradesTab />
          </TabsContent>
          <TabsContent value="behaviour" className="school-tabpanel">
            <BehaviourTab />
          </TabsContent>
        </Tabs>
      </div>
      <ImportGradesDialog open={importing} onClose={() => setImporting(false)} />
    </Shell>
  );
}
