'use client';

import { Suspense } from 'react';
import { SubjectsCatalogue } from './subjects-catalogue';

/** The subject catalogue on its own, reached from the timetable. School setup shows it as a tab. */
export default function SubjectsPage() {
  return (
    <Suspense fallback={null}>
      <SubjectsCatalogue />
    </Suspense>
  );
}
