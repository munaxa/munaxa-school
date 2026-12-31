'use client';

import type { ReactNode } from 'react';
import { FlowNumber } from '@/components/flow-number';
import { StatCard } from '@/components/stat-board';

/**
 * A number card for the class pages: label, big figure (rolls up on first view, still under
 * reduced motion) and a short hint. Same light teal card as everywhere (see `StatCard`).
 */
export function StatTile({
  label,
  value,
  suffix,
  decimals = 0,
  hint,
  empty,
}: {
  label: string;
  value: number | null;
  suffix?: string;
  decimals?: number;
  hint?: ReactNode;
  /** Shown instead of the figure when `value` is null. */
  empty?: string;
}) {
  return (
    <StatCard
      label={label}
      hint={hint}
      value={
        value === null ? (
          <span className="text-muted-foreground text-sm font-normal">{empty}</span>
        ) : (
          <FlowNumber value={value} decimals={decimals} {...(suffix ? { suffix } : {})} />
        )
      }
    />
  );
}

/** The plain number card used on the other screens (students, finance, HR, transport). */
export function SchoolStat({
  label,
  value,
  hint,
  tone,
  loading,
  className,
}: {
  label: ReactNode;
  value: ReactNode;
  hint?: ReactNode;
  tone?: 'warning' | 'danger';
  loading?: boolean;
  className?: string;
}) {
  return (
    <StatCard
      label={label}
      value={value}
      {...(hint ? { hint } : {})}
      {...(tone ? { tone } : {})}
      {...(loading ? { loading } : {})}
      {...(className ? { className } : {})}
    />
  );
}

/** Today as YYYY-MM-DD in the browser's own day. */
export function todayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
