'use client';

import { Shell, usePrincipal } from '@/components/shell';
import { SetupChecklist } from '@/components/setup-checklist';
import { TodayDeskHome } from '@/components/today-desk';

/**
 * Home: the Today desk (owner pick, 28 Dec 2026). A new school's first-time setup steps stay on
 * top until every step is done (walkthrough H-5).
 */
export default function Home() {
  return (
    <Shell>
      <HomeBody />
    </Shell>
  );
}

function HomeBody() {
  const principal = usePrincipal();
  const canSetUp =
    principal.isPlatform ||
    principal.permissions.includes('*') ||
    principal.permissions.includes('academicyear:manage');
  return (
    <div className="w-full space-y-6">
      {canSetUp ? <SetupChecklist /> : null}
      <TodayDeskHome />
    </div>
  );
}
