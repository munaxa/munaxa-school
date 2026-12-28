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

export type SectionKey = 'students' | 'hr';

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
