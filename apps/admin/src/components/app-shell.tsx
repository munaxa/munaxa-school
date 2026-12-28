'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { ColumnResize } from './column-resize';
import {
  AppShell as PlatformAppShell,
  AppShellProvider,
  Badge,
  Button,
  NavigationDrawer,
  SidebarNav,
  SidebarTrigger,
  TopBar,
  cn,
  type NavigationGroup,
  type RenderNavigationLink,
  ProductLogo,
} from '@munaxa/ui';
import { displayOf, logout, type Principal } from '@/lib/auth';
import { clearPrincipalCache } from '@/lib/session';
import { advancedApi } from '@/lib/advanced';
import { useCurrentYear } from './current-year-provider';
import { ThemeLocaleToggle } from './theme-locale-toggle';
import { GlobalSearch } from './global-search';
import { useI18n } from './i18n-provider';
import { NavIcon, type NavIconKey } from './nav-icons';
import { usePrivacy } from './privacy-provider';
import { PasskeysLink } from './passkeys-link';
import { SectionNav } from './section-nav';
import { SECTIONS, pathMatches, tabVisible, type SectionKey } from '@/lib/sections';

interface NavItem {
  href: string;
  labelKey: string;
  /** Sidebar icon (see nav-icons.tsx). */
  icon: NavIconKey;
  /** Permission required to see this item; omitted = always visible. */
  perm?: string;
  /** Feature flag gating this item; when set, the item is hidden unless the flag is enabled. */
  flag?: string;
  /** One entry for a whole section (lib/sections.ts): visible when any of its tabs is, opens
   *  the first tab the user may see, and stays lit on every page of the section. */
  section?: SectionKey;
}

/**
 * The School menu (owner pick "Today desk", 28 Dec 2026): eleven entries in a teal bar across the
 * top, every other page a folder tab under one of them (lib/sections.ts). An entry is hidden when
 * the user may open none of its pages. My HR and My team live in the name menu at the top end.
 */
const NAV_ITEMS: NavItem[] = [
  { href: '/', labelKey: 'nav.home', icon: 'dashboard' },
  { href: '/people/students', labelKey: 'nav.people', icon: 'students', section: 'students' },
  { href: '/people/parents', labelKey: 'nav.parents', icon: 'parents', perm: 'parent:manage' },
  { href: '/admissions', labelKey: 'nav.admissions', icon: 'enrollment', section: 'admissions' },
  { href: '/people/employees', labelKey: 'nav.hrSection', icon: 'employees', section: 'hr' },
  { href: '/timetable', labelKey: 'nav.teaching', icon: 'academics', section: 'teaching' },
  { href: '/finance', labelKey: 'nav.finance', icon: 'finance', section: 'finance' },
  {
    href: '/communication',
    labelKey: 'nav.messages',
    icon: 'communication',
    perm: 'announcement:manage',
  },
  { href: '/fleet', labelKey: 'nav.services', icon: 'fleet', section: 'services' },
  { href: '/reports', labelKey: 'nav.reports', icon: 'reports', perm: 'report:read' },
  {
    href: '/settings/organization',
    labelKey: 'nav.settings',
    icon: 'settings',
    section: 'settings',
  },
];

/** The person's own pages, in the name menu. */
const ME_ITEMS: NavItem[] = [
  { href: '/me/hr', labelKey: 'nav.myHr', icon: 'employees', perm: 'ess:read' },
  { href: '/me/team', labelKey: 'nav.myTeam', icon: 'employees', perm: 'team:read' },
];

/**
 * Authenticated application shell: a brand sidebar with permission-filtered navigation and a
 * top bar. On small screens the sidebar collapses behind a hamburger toggle that opens the same
 * navigation as a slide-in drawer. RTL-safe (logical properties). Pages render inside `children`.
 */
export function AppShell({
  principal,
  children,
}: {
  principal: Principal;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const { t, locale } = useI18n();
  const privacy = usePrivacy();
  const [searchOpen, setSearchOpen] = useState(false);
  // Enabled feature flags; `null` while loading so flagged items stay hidden until known.
  const [flags, setFlags] = useState<Record<string, boolean> | null>(null);

  // Global search keyboard shortcut: ⌘K / Ctrl-K.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  const held = new Set(principal.permissions);
  // Names, not internal ids or role keys (walkthrough M-2, L-1).
  const shown = displayOf(principal, locale);
  // Only users who can actually see money get the Privacy Mode control.
  const canFinance = principal.isPlatform || held.has('finance:read');
  // Fail closed: an item is visible only when the user actually holds its permission. The API
  // enforces the same permissions server-side, so this just keeps the nav honest.
  const sectionTabs = (key: SectionKey) =>
    SECTIONS[key].filter((tab) => tabVisible(tab, held, flags));
  const canSee = (i: NavItem) =>
    i.section
      ? sectionTabs(i.section).length > 0
      : (!i.perm || held.has(i.perm)) && (!i.flag || flags?.[i.flag] === true);

  // Load the modules that work (switched on and in the plan) so the rest drop out of the
  // navigation entirely. Read from /feature-flags/on, which every signed-in user may read, so
  // staff who cannot manage the switches (HR, fleet, library) still see the modules that are on.
  useEffect(() => {
    advancedApi
      .modulesOn()
      .then((keys) => setFlags(Object.fromEntries(keys.map((k) => [k, true]))))
      .catch(() => setFlags({}));
  }, []);

  async function onLogout() {
    await logout();
    clearPrincipalCache();
    router.replace('/login');
  }

  /*
   * Exactly one menu entry is lit (owner 28 Dec: Fee approvals lit Admissions too, Subjects lit
   * Timetable). An entry matches its own page and pages below it; when two entries match, the
   * longer (more specific) address wins. A section entry matches every page of its section.
   */
  const visibleItems = NAV_ITEMS.filter(canSee);
  const matchLength = (item: NavItem): number => {
    const hrefs = item.section ? SECTIONS[item.section].map((tab) => tab.href) : [item.href];
    return Math.max(-1, ...hrefs.filter((h) => pathMatches(pathname, h)).map((h) => h.length));
  };
  const best = Math.max(-1, ...visibleItems.map(matchLength));
  const isActive = (item: NavItem) => best >= 0 && matchLength(item) === best;
  const hrefOf = (item: NavItem) =>
    item.section ? (sectionTabs(item.section)[0]?.href ?? item.href) : item.href;

  /*
   * Navigation, fully resolved before it reaches the platform. Permissions and feature flags are
   * business rules — the shared shell receives the answers, not the questions. The same eleven
   * entries fill the teal bar on wide screens and the drawer on narrow ones.
   */
  const navItems = visibleItems.map((item) => ({
    href: hrefOf(item),
    label: t(item.labelKey),
    icon: <NavIcon name={item.icon} />,
    active: isActive(item),
  }));
  const groups: NavigationGroup[] = [{ id: 'root', items: navItems }];
  const meItems = ME_ITEMS.filter(canSee);

  // The platform imports no router. Next's typed routes cannot see hrefs coming from the static
  // nav table, so the cast is required by `next build` exactly as it was before.
  const renderLink: RenderNavigationLink = ({ href, children, ...rest }) => (
    // eslint-disable-next-line @typescript-eslint/no-unnecessary-type-assertion
    <Link href={href as never} {...rest}>
      {children}
    </Link>
  );

  const navLabel = t('shell.mainNavigation');

  const sessionFooter = (
    <div
      className="rounded-lg border border-border bg-background/40 p-3 text-xs"
      aria-label={`${shown.person || shown.role || '—'} · ${shown.school ?? ''}`}
    >
      <p className="truncate font-medium">{shown.person || shown.role || '—'}</p>
      <p className="truncate text-muted-foreground">
        {[shown.role, shown.school].filter(Boolean).join(' · ')}
      </p>
    </div>
  );

  const backdrop = (
    /* Aurora backdrop — a brand-tinted mesh behind all content (decorative). */
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 -z-10"
      style={{
        background:
          'radial-gradient(1200px 560px at 8% -10%, color-mix(in oklch, var(--accent-cool) 14%, transparent), transparent 60%), radial-gradient(1000px 520px at 100% -8%, color-mix(in oklch, var(--primary) 16%, transparent), transparent 60%)',
      }}
    />
  );

  return (
    <AppShellProvider>
      <PlatformAppShell
        backdrop={backdrop}
        skipLinkLabel={t('shell.skipToContent')}
        drawer={
          <NavigationDrawer
            label={navLabel}
            brand={<ProductLogo variant="horizontal" height={26} priority />}
            footer={sessionFooter}
            closeLabel={t('shell.closeMenu')}
          >
            <SidebarNav
              groups={groups}
              label={navLabel}
              renderLink={renderLink}
              collapsed={false}
            />
          </NavigationDrawer>
        }
        topBar={
          <>
            <nav
              aria-label={navLabel}
              className="school-topnav hidden items-center gap-1 overflow-x-auto px-6 md:flex"
            >
              <Link href="/" className="dark me-4 flex shrink-0 items-center">
                <ProductLogo variant="horizontal" height={26} priority />
              </Link>
              {navItems.map((item) => (
                <Link
                  key={item.href}
                  href={item.href as never}
                  aria-current={item.active ? 'page' : undefined}
                  className="school-topnav-link"
                >
                  {item.label}
                </Link>
              ))}
            </nav>
            <TopBar
              actions={
                <>
                  {/* The year badge reads an endpoint only year managers and admissions may call;
                    for anyone else it would always say "No active academic year" (H-7). */}
                  {held.has('academicyear:manage') || held.has('enrollment:manage') ? (
                    <CurrentYearIndicator />
                  ) : null}
                  {shown.school ? (
                    <span
                      className="hidden items-center gap-2 rounded-lg border border-border px-3 py-1.5 2xl:flex"
                      title={shown.school}
                    >
                      <NavIcon name="structure" className="shrink-0 text-muted-foreground" />
                      <span className="max-w-[200px] truncate text-xs font-medium">
                        {shown.school}
                      </span>
                    </span>
                  ) : null}
                  {canFinance ? (
                    <button
                      type="button"
                      onClick={privacy.toggle}
                      aria-pressed={privacy.enabled}
                      title={privacy.enabled ? t('privacy.reveal') : t('privacy.hide')}
                      className={cn(
                        'hidden h-9 items-center gap-2 rounded-lg border px-3 text-xs font-medium transition-colors sm:flex',
                        privacy.enabled
                          ? 'border-primary/30 bg-primary/10 text-primary-strong'
                          : 'border-border text-muted-foreground hover:bg-accent',
                      )}
                    >
                      {privacy.enabled ? <EyeOffIcon /> : <EyeIcon />}
                      <span className="hidden lg:inline">
                        {privacy.enabled ? t('privacy.on') : t('privacy.off')}
                      </span>
                    </button>
                  ) : null}
                  <ThemeLocaleToggle />
                  <button
                    type="button"
                    aria-label={t('shell.notifications')}
                    className="hidden h-9 w-9 items-center justify-center rounded-md border border-border text-muted-foreground transition-colors hover:bg-accent hover:text-foreground sm:flex"
                  >
                    <BellIcon />
                  </button>
                  {/* The name menu: the person's own pages (My HR, My team), moved here from the
                    side menu with the new top menu (owner pick, 28 Dec 2026). */}
                  <details className="school-me relative">
                    <summary
                      className="flex cursor-pointer list-none items-center gap-2 rounded-lg border border-border py-1 ps-1 pe-2 [&::-webkit-details-marker]:hidden"
                      aria-label={shown.person || t('shell.account')}
                    >
                      <span
                        aria-hidden="true"
                        className="flex h-8 w-8 items-center justify-center rounded-full bg-primary/10 text-sm font-semibold text-primary-strong"
                      >
                        {(shown.person || shown.role || 'U')[0]?.toUpperCase()}
                      </span>
                      <span className="hidden leading-tight xl:block">
                        <span className="block max-w-[160px] truncate text-xs font-medium">
                          {shown.person || t('shell.account')}
                        </span>
                        <span className="block max-w-[160px] truncate text-[10px] text-muted-foreground">
                          {shown.role ?? ''}
                        </span>
                      </span>
                    </summary>
                    {meItems.length > 0 ? (
                      <div className="absolute end-0 top-full z-dropdown mt-2 min-w-48 rounded-xl border border-border bg-card p-1.5 shadow-lg">
                        {meItems.map((item) => (
                          <Link
                            key={item.href}
                            href={item.href as never}
                            className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm hover:bg-accent"
                          >
                            <NavIcon name={item.icon} className="text-muted-foreground" />
                            {t(item.labelKey)}
                          </Link>
                        ))}
                      </div>
                    ) : null}
                  </details>
                  <PasskeysLink />
                  <Button variant="outline" size="sm" onClick={() => void onLogout()}>
                    {t('auth.signOut')}
                  </Button>
                </>
              }
            >
              <SidebarTrigger label={t('shell.openMenu')} />
              {/* Search — opens the ⌘K palette; styled as the global search bar. */}
              <button
                type="button"
                onClick={() => setSearchOpen(true)}
                aria-label={t('search.title')}
                aria-keyshortcuts="Control+K Meta+K"
                className="flex h-9 min-w-0 max-w-xl flex-1 items-center gap-2 rounded-lg border border-border bg-background px-3 text-sm text-muted-foreground transition-colors hover:bg-accent"
              >
                <span aria-hidden="true">⌕</span>
                <span className="flex-1 truncate text-start">{t('search.placeholder')}</span>
                <kbd className="hidden rounded border border-border px-1 font-mono text-[10px] sm:inline">
                  ⌘K
                </kbd>
              </button>
            </TopBar>
          </>
        }
      >
        <div className="school-page p-6">
          <SectionNav pathname={pathname} held={held} flags={flags} />
          {children}
        </div>
        <ColumnResize pathname={pathname} />
      </PlatformAppShell>

      <GlobalSearch open={searchOpen} onClose={() => setSearchOpen(false)} principal={principal} />
    </AppShellProvider>
  );
}

/**
 * Top-bar indicator of the current (ACTIVE) Academic Year — visible across the whole Admin Portal.
 * Falls back to a "Finish setup" link when no year is active. Read-only; never mutates anything.
 * The year comes from {@link useCurrentYear}, so activating or closing a year updates this badge
 * on the spot — no page reload needed.
 */
function CurrentYearIndicator() {
  const { t } = useI18n();
  const { year } = useCurrentYear();

  if (year === undefined) return null; // still loading — render nothing to avoid a flash

  if (!year) {
    return (
      <Link
        href={'/#setup'}
        className="hidden items-center gap-2 whitespace-nowrap rounded-lg border border-accent-warm/40 bg-accent-warm/10 px-3 py-1.5 text-xs font-medium text-accent-warm xl:flex"
        title={t('shell.noActiveYear')}
      >
        <span>{t('shell.noActiveYear')}</span>
        <span className="opacity-70">· {t('shell.finishSetup')}</span>
      </Link>
    );
  }

  return (
    <Link
      href="/structure?tab=years"
      className="hidden items-center gap-2 whitespace-nowrap rounded-lg border border-border px-3 py-1.5 xl:flex"
      title={t('shell.academicYear')}
    >
      <span className="font-mono text-xs text-muted-foreground">{year.name}</span>
      <Badge tone="success">{t('academicYear.status.ACTIVE')}</Badge>
    </Link>
  );
}

/** Top-bar notifications glyph (decorative; same stroke convention as nav-icons). */
function BellIcon() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M6 9a6 6 0 0 1 12 0c0 5 1.5 6 1.5 6h-15S6 14 6 9M10 19a2 2 0 0 0 4 0" />
    </svg>
  );
}

/** Privacy Mode "on" glyph — an eye with a slash (figures hidden). */
function EyeOffIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M2 12s3.5-6.5 10-6.5c1.6 0 3 .4 4.2 1M22 12s-3.5 6.5-10 6.5c-1.6 0-3-.4-4.2-1" />
      <path d="M9.9 9.9a3 3 0 0 0 4.2 4.2M3 3l18 18" />
    </svg>
  );
}

/** Privacy Mode "off" glyph — an open eye (figures visible). */
function EyeIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M2 12s3.5-6.5 10-6.5S22 12 22 12s-3.5 6.5-10 6.5S2 12 2 12Z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}
