'use client';

import type { ReactNode } from 'react';
import { CountUp, cn } from '@munaxa/ui';

export type TileTone = 'teal' | 'sky' | 'rose' | 'sand';

/**
 * A soft tinted number tile for the class pages: label, big figure (counts up on first view, still
 * under reduced motion), a short hint, and an icon in the far corner. The tint comes from the
 * School theme tokens (see `.school-tile` in globals.css).
 */
export function StatTile({
  label,
  value,
  suffix,
  decimals = 0,
  hint,
  icon,
  tone,
  empty,
}: {
  label: string;
  value: number | null;
  suffix?: string;
  decimals?: number;
  hint?: ReactNode;
  icon: ReactNode;
  tone: TileTone;
  /** Shown instead of the figure when `value` is null. */
  empty?: string;
}) {
  return (
    <div className={cn('school-tile flex flex-col gap-3 p-5', `school-tile--${tone}`)}>
      <div className="flex items-start justify-between gap-3">
        <p className="text-sm font-medium">{label}</p>
        <span
          className="school-tile-icon grid size-9 shrink-0 place-items-center rounded-full"
          aria-hidden
        >
          {icon}
        </span>
      </div>
      {value === null ? (
        <p className="text-muted-foreground text-sm">{empty}</p>
      ) : (
        <p className="font-display text-3xl font-semibold tabular-nums">
          <CountUp value={value} decimals={decimals} {...(suffix ? { suffix } : {})} />
        </p>
      )}
      {hint ? <p className="text-muted-foreground text-xs">{hint}</p> : null}
    </div>
  );
}

/**
 * The plain number tile used on the existing screens (students, finance, HR, transport): the same
 * tinted look as the class pages, without an icon. Leave `tone` out to take the next colour in the
 * row.
 */
export function SchoolStat({
  label,
  value,
  tone,
  loading,
  className,
}: {
  label: ReactNode;
  value: ReactNode;
  tone?: TileTone;
  loading?: boolean;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'school-tile flex h-full flex-col gap-1.5 p-4',
        `school-tile--${tone ?? 'auto'}`,
        className,
      )}
    >
      <p className="text-sm leading-snug font-medium">{label}</p>
      {loading ? (
        <div className="bg-secondary/60 h-8 w-16 animate-pulse rounded" aria-hidden />
      ) : (
        <p className="font-display text-2xl font-semibold tabular-nums">{value}</p>
      )}
    </div>
  );
}

/** Small line icons for the tiles (decorative; the label carries the meaning). */
export function TileIcon({
  name,
}: {
  name: 'classes' | 'students' | 'attendance' | 'average' | 'missing' | 'plans';
}) {
  const paths: Record<typeof name, ReactNode> = {
    classes: (
      <>
        <rect x="4" y="3.5" width="16" height="6" rx="1" />
        <path d="M5 14h5M14 14h5M5 19h5M14 19h5" />
      </>
    ),
    students: (
      <>
        <circle cx="9" cy="8" r="3.2" />
        <path d="M2.5 20a6.5 6.5 0 0 1 13 0M17 5.2a3.2 3.2 0 0 1 0 5.6M21.5 20a5.6 5.6 0 0 0-4-5.4" />
      </>
    ),
    attendance: (
      <>
        <rect x="4" y="4.5" width="16" height="16" rx="2" />
        <path d="M4 9.5h16M8.5 3v3M15.5 3v3M8.5 15l2.2 2.2 4.8-4.7" />
      </>
    ),
    average: <path d="M4 19h16M6 15l4-4 3 3 5-6" />,
    missing: (
      <>
        <path d="M7 3.5h7l4 4V20a.5.5 0 0 1-.5.5h-10.5a.5.5 0 0 1-.5-.5V4a.5.5 0 0 1 .5-.5Z" />
        <path d="M12 10v4M12 17h.01" />
      </>
    ),
    plans: (
      <>
        <rect x="4" y="4.5" width="16" height="16" rx="2" />
        <path d="M4 9.5h16M8.5 3v3M15.5 3v3M8 13.5h5M8 17h8" />
      </>
    ),
  };
  return (
    <svg
      viewBox="0 0 24 24"
      className="size-[18px]"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {paths[name]}
    </svg>
  );
}

/** Today as YYYY-MM-DD in the browser's own day. */
export function todayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
