'use client';

import type { ReactNode } from 'react';
import { CountUp } from '@munaxa/ui';

/**
 * A card value as the cards receive it: a number, or text such as "12", "1,250", "45%" or
 * "1234.500 JOD". A plain number, a percentage or a JOD amount rolls into place with the kit's
 * `CountUp` (NumberFlow, owner 31 Dec 2026); anything else (a dash, "12 / 30", a badge) shows as
 * it is.
 */
export function rollable(value: ReactNode): ReactNode {
  if (typeof value === 'number') return Number.isFinite(value) ? <CountUp value={value} /> : value;
  if (typeof value !== 'string') return value;
  const m = /^(-?(?:\d{1,3}(?:,\d{3})+|\d+))(?:\.(\d+))?( JOD|%)?$/.exec(value);
  if (!m) return value;
  const decimals = m[2]?.length ?? 0;
  return (
    <CountUp
      value={Number(`${(m[1] ?? '').replaceAll(',', '')}${m[2] ? `.${m[2]}` : ''}`)}
      decimals={decimals}
      {...(m[3] ? { suffix: m[3] } : {})}
    />
  );
}
