/**
 * Menu sections that hold several pages behind one menu entry (owner, 28 Dec 2026): "all HR
 * work under HR" and the student pages under Students. Each page keeps its own address, so old
 * links still open; the side menu shows one entry per section and the page shows the section's
 * tabs at the top (components/section-nav.tsx).
 */
export interface SectionTab {
  href: string;
  labelKey: string;
  /** Visible when the user holds ANY of these permissions. */
  perms: string[];
  /** Feature flag that must be on (optional modules). */
  flag?: string;
}

export type SectionKey =
  'students' | 'hr' | 'admissions' | 'teaching' | 'finance' | 'services' | 'settings';

/** The menu entry's name for each section, also the name of its row of tabs. */
export const SECTION_LABELS: Record<SectionKey, string> = {
  students: 'nav.people',
  hr: 'nav.hrSection',
  admissions: 'nav.admissions',
  teaching: 'nav.teaching',
  finance: 'nav.finance',
  services: 'nav.services',
  settings: 'nav.settings',
};

export const SECTIONS: Record<SectionKey, SectionTab[]> = {
  students: [
    { href: '/people/students', labelKey: 'nav.people', perms: ['student:manage'] },
    { href: '/attendance', labelKey: 'nav.attendance', perms: ['attendance:read'] },
    { href: '/people/cards', labelKey: 'nav.cards', perms: ['card:read'] },
    { href: '/presence', labelKey: 'nav.presence', perms: ['presence:read'] },
  ],
  hr: [
    { href: '/people/employees', labelKey: 'nav.hrStaff', perms: ['employee:read'] },
    { href: '/people/teachers', labelKey: 'nav.teachers', perms: ['teacher:manage'] },
    { href: '/people/leave', labelKey: 'nav.leave', perms: ['staff-leave:read'] },
    {
      href: '/people/attendance-ops',
      labelKey: 'nav.staffAttendance',
      perms: ['staff-attendance:read'],
    },
    { href: '/people/payroll', labelKey: 'nav.payroll', perms: ['payroll:prepare'] },
    { href: '/people/assets', labelKey: 'nav.assets', perms: ['asset:read'] },
    {
      href: '/people/recruitment',
      labelKey: 'nav.recruitment',
      perms: ['recruitment:read'],
      flag: 'recruitment',
    },
    {
      href: '/people/performance',
      labelKey: 'nav.performance',
      perms: ['performance:read'],
      flag: 'performance',
    },
    {
      href: '/people/training',
      labelKey: 'nav.training',
      perms: ['training:read'],
      flag: 'training',
    },
    {
      href: '/people/org',
      labelKey: 'nav.hrSettings',
      perms: ['hr:org:read', 'staff-leave:read', 'staff-attendance:read'],
    },
  ],
  // The new School design (owner pick "Today desk", 28 Dec 2026): eleven menu entries, the rest
  // of the pages as tabs under them. Each tab keeps the permission and module switch it had as a
  // menu entry.
  admissions: [
    { href: '/admissions', labelKey: 'nav.applications', perms: ['enrollment:manage'] },
    { href: '/admissions/approvals', labelKey: 'nav.feeApprovals', perms: ['finance:approve'] },
    {
      href: '/admissions/reports',
      labelKey: 'nav.admissionsReports',
      perms: ['enrollment:manage'],
    },
  ],
  teaching: [
    { href: '/timetable', labelKey: 'nav.timetable', perms: ['timetable:read'] },
    { href: '/timetable/subjects', labelKey: 'nav.subjects', perms: ['timetable:read'] },
    { href: '/classes', labelKey: 'nav.myClasses', perms: ['homework:manage'] },
    { href: '/lesson-plans', labelKey: 'nav.lessonPlans', perms: ['homework:manage'] },
    { href: '/academics', labelKey: 'nav.academics', perms: ['grade:read'] },
    { href: '/class-days', labelKey: 'nav.classDays', perms: ['announcement:manage'] },
    { href: '/exam-schedules', labelKey: 'nav.examSchedules', perms: ['timetable:manage'] },
  ],
  finance: [
    { href: '/finance', labelKey: 'nav.financeOverview', perms: ['finance:read'] },
    { href: '/finance/collections', labelKey: 'nav.collections', perms: ['finance:read'] },
    { href: '/finance/fee-config', labelKey: 'nav.feeConfig', perms: ['finance:manage'] },
    { href: '/finance/reports', labelKey: 'nav.financeReports', perms: ['finance:read'] },
  ],
  services: [
    { href: '/fleet', labelKey: 'nav.fleet', perms: ['bus:read'], flag: 'bus_tracking' },
    {
      href: '/library',
      labelKey: 'nav.library',
      perms: ['library:read'],
      flag: 'library_management',
    },
    {
      href: '/inventory',
      labelKey: 'nav.inventory',
      perms: ['inventory:read'],
      flag: 'inventory_management',
    },
    { href: '/clinic', labelKey: 'nav.clinic', perms: ['clinic:read'], flag: 'school_clinic' },
  ],
  settings: [
    {
      href: '/settings/organization',
      labelKey: 'nav.organization',
      perms: ['organization:read'],
    },
    { href: '/structure', labelKey: 'nav.structure', perms: ['school:manage'] },
    { href: '/settings/class-times', labelKey: 'nav.classTimes', perms: ['timetable:manage'] },
    { href: '/settings/exams', labelKey: 'nav.exams', perms: ['grade:manage'] },
    {
      href: '/settings/attendance',
      labelKey: 'nav.attendanceSettings',
      perms: ['attendance:read'],
    },
    { href: '/modules', labelKey: 'nav.modules', perms: ['featureflag:manage'] },
    {
      href: '/settings/integrations/jofotara',
      labelKey: 'nav.integrations',
      perms: ['finance:manage'],
    },
    { href: '/settings/users', labelKey: 'nav.users', perms: ['user:manage'] },
    { href: '/settings/sign-in', labelKey: 'nav.signIn', perms: ['user:manage'] },
  ],
};

/** True when `pathname` is `href` itself or a page below it (`/a` matches `/a/b`, not `/ab`). */
export function pathMatches(pathname: string, href: string): boolean {
  if (href === '/') return pathname === '/';
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function tabVisible(
  tab: SectionTab,
  held: ReadonlySet<string>,
  flags: Record<string, boolean> | null,
): boolean {
  const permitted = tab.perms.some((p) => held.has(p));
  return permitted && (!tab.flag || flags?.[tab.flag] === true);
}
