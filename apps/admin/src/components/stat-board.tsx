'use client';

import type { Route } from 'next';
import { Children, type ReactNode } from 'react';
import Link from 'next/link';
import { cn } from '@munaxa/ui';
import { rollable } from '@/components/flow-number';

/**
 * School's number cards (owner, 21 Dec 2026: "redesign the School cards as we did in Work, to not
 * be as AI created"; picked the big card with very light teal, shadowed cards). One colour only:
 * one big dark teal card for the figure that needs doing, and light teal shadowed cards with a
 * thin bar for the rest. Every figure is the caller's; nothing is worked out here. A number, a
 * percentage or a JOD amount rolls into place (`rollable`); other text shows as it is.
 */

/** One light teal card: label (and a short second line) on one side, the figure on the other. */
export function StatCard({
  label,
  hint,
  value,
  tone,
  loading,
  className,
}: {
  label: ReactNode;
  hint?: ReactNode;
  value: ReactNode;
  /** Colour of the figure: orange for money still owed, red for something late. */
  tone?: 'warning' | 'danger';
  loading?: boolean;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'school-stat flex h-full min-h-[6rem] min-w-0 flex-wrap items-center justify-between gap-x-4 gap-y-1 px-5 py-4',
        className,
      )}
    >
      <span className="flex min-w-[7rem] flex-1 items-center gap-3">
        <span aria-hidden className="school-stat-bar h-11 w-1 shrink-0 rounded-full" />
        <span className="flex min-w-0 flex-col">
          <span className="text-lg leading-snug font-semibold">{label}</span>
          {hint ? <span className="text-muted-foreground text-[15px]">{hint}</span> : null}
        </span>
      </span>
      {loading ? (
        <span className="bg-secondary/60 h-8 w-14 shrink-0 animate-pulse rounded" aria-hidden />
      ) : (
        <span
          className={cn(
            // A long figure drops under the label and, if still too wide, wraps inside the card
            // instead of running out of it.
            'school-stat-value font-display ms-auto max-w-full min-w-0 font-semibold break-words tabular-nums',
            typeof value === 'string' && value.length > 14
              ? 'text-2xl'
              : typeof value === 'string' && value.length > 8
                ? 'text-3xl'
                : 'text-4xl',
            tone === 'warning' && 'text-warning-strong',
            tone === 'danger' && 'text-destructive-strong',
          )}
        >
          {rollable(value)}
        </span>
      )}
    </div>
  );
}

/** The big dark teal card, for the one figure that needs doing on the page. */
export function StatLead({
  label,
  hint,
  value,
  action,
  children,
  className,
}: {
  label: ReactNode;
  hint?: ReactNode;
  value: ReactNode;
  /** The button on the card, when the page has somewhere to send the user. */
  action?: { label: string; href: Route };
  /** A button that acts on the page itself (Attendance: "Mark all present"). */
  children?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'school-lead flex h-full min-h-48 flex-col justify-center gap-5 p-6',
        className,
      )}
    >
      <div className="flex flex-col gap-2">
        <span className="font-display text-5xl leading-none font-semibold tabular-nums">
          <bdi>{rollable(value)}</bdi>
        </span>
        <span className="text-xl font-semibold">{label}</span>
        {hint ? <span className="text-base text-white/80">{hint}</span> : null}
      </div>
      {action ? (
        <Link
          href={action.href}
          className="text-primary-800 inline-flex w-fit items-center gap-2 rounded-xl bg-white px-5 py-2.5 text-[15px] font-semibold hover:bg-white/90"
        >
          {action.label}
          <span aria-hidden className="inline-block rtl:-scale-x-100">
            →
          </span>
        </Link>
      ) : null}
      {children}
    </div>
  );
}

/** The white button on the big card, for an action on the page. */
export const leadButtonClass =
  'text-primary-800 inline-flex w-fit items-center gap-2 rounded-xl bg-white px-5 py-2.5 text-[15px] font-semibold hover:bg-white/90 disabled:opacity-60';

/**
 * The big card beside the other cards, two to a row. With more than four cards they go three to
 * a row on wide screens, so the big card stays short and its text and button sit together.
 */
export function StatBoard({ lead, children }: { lead: ReactNode; children: ReactNode }) {
  const many = Children.count(children) > 4;
  return (
    <section
      className={cn(
        'grid gap-4',
        many ? 'lg:grid-cols-[1fr_2fr] xl:grid-cols-[1fr_3fr]' : 'lg:grid-cols-[1.25fr_2fr]',
      )}
    >
      {lead}
      <div className={cn('grid gap-4 sm:grid-cols-2', many && 'xl:grid-cols-3')}>{children}</div>
    </section>
  );
}
