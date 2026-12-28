'use client';

import Link from 'next/link';
import { useI18n } from './i18n-provider';
import { NeedsHere } from './needs-here';
import { SECTIONS, SECTION_LABELS, pathMatches, tabVisible, type SectionKey } from '@/lib/sections';

/**
 * The tabs of a menu section (owner, 28 Dec 2026): HR shows Staff, Teachers, Leave, Staff
 * attendance, Payroll sheet, Assets (plus the optional modules that are on) and HR settings;
 * Students shows Students, Attendance, Student cards and Presence & gate. Rendered by the app
 * shell above any page that belongs to a section, so every page of it shares one row of tabs.
 */
export function SectionNav({
  pathname,
  held,
  flags,
}: {
  pathname: string;
  held: ReadonlySet<string>;
  flags: Record<string, boolean> | null;
}) {
  const { t } = useI18n();
  // The section whose tab matches this address most closely (`/settings/attendance` is a
  // Settings page, not a Students one, though both sections hold an attendance tab).
  let key: SectionKey | undefined;
  let longest = -1;
  for (const k of Object.keys(SECTIONS) as SectionKey[]) {
    for (const tab of SECTIONS[k]) {
      if (pathMatches(pathname, tab.href) && tab.href.length > longest) {
        key = k;
        longest = tab.href.length;
      }
    }
  }
  if (!key) return null;
  const tabs = SECTIONS[key].filter((tab) => tabVisible(tab, held, flags));
  const current = tabs.reduce<string | null>(
    (best, tab) =>
      pathMatches(pathname, tab.href) && tab.href.length > (best?.length ?? -1) ? tab.href : best,
    null,
  );

  // The section's own first page (not a record under it) shows what needs the person there.
  const needs = tabs[0] && pathname === tabs[0].href ? <NeedsHere section={key} /> : null;
  // A single tab is just the page itself: no row needed.
  if (tabs.length < 2) return needs;

  return (
    <>
      <nav aria-label={t(SECTION_LABELS[key])} className="school-section-nav">
        {tabs.map((tab) => (
          <Link
            key={tab.href}
            href={tab.href as never}
            aria-current={tab.href === current ? 'page' : undefined}
            className="school-section-tab"
          >
            {t(tab.labelKey)}
          </Link>
        ))}
      </nav>
      {needs}
    </>
  );
}
