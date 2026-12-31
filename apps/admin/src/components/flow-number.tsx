'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import NumberFlow from '@number-flow/react';

/**
 * A card figure that rolls (owner, 31 Dec 2026: picked NumberFlow for the number cards). The first
 * time the card comes into view the digits roll up from 0, like the old count-up; after that, a new
 * value rolls only the digits that change. The figure is the caller's; nothing is worked out here.
 *
 * Under prefers-reduced-motion NumberFlow shows the value at once, with no roll. Digits stay Western
 * (1, 2, 3) in Arabic too, as the cards showed them before.
 */
export function FlowNumber({
  value,
  decimals = 0,
  suffix,
  prefix,
}: {
  value: number;
  decimals?: number;
  suffix?: string;
  prefix?: string;
}) {
  const ref = useRef<HTMLSpanElement | null>(null);
  const [shown, setShown] = useState(value);
  const [seen, setSeen] = useState(false);

  // Roll up from 0 the first time the figure scrolls into view.
  useEffect(() => {
    const node = ref.current;
    if (!node || seen) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setSeen(true);
      return;
    }
    setShown(0);
    const io = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        io.disconnect();
        requestAnimationFrame(() => setSeen(true));
      },
      { threshold: 0.4 },
    );
    io.observe(node);
    return () => io.disconnect();
  }, [seen]);

  useEffect(() => {
    if (seen) setShown(value);
  }, [seen, value]);

  return (
    <span ref={ref} className="inline-flex">
      <NumberFlow
        value={shown}
        animated={seen}
        locales="en-GB"
        format={{ minimumFractionDigits: decimals, maximumFractionDigits: decimals }}
        {...(prefix ? { prefix } : {})}
        {...(suffix ? { suffix } : {})}
      />
    </span>
  );
}

/**
 * A card value as the cards receive it: a number, or text such as "12", "1,250", "45%" or "1234.500 JOD".
 * A plain number, a percentage or a JOD amount rolls; anything else (a dash, "12 / 30", a badge)
 * shows as it is.
 */
export function rollable(value: ReactNode): ReactNode {
  if (typeof value === 'number')
    return Number.isFinite(value) ? <FlowNumber value={value} /> : value;
  if (typeof value !== 'string') return value;
  const m = /^(-?(?:\d{1,3}(?:,\d{3})+|\d+))(?:\.(\d+))?( JOD|%)?$/.exec(value);
  if (!m) return value;
  const decimals = m[2]?.length ?? 0;
  return (
    <FlowNumber
      value={Number(`${(m[1] ?? '').replaceAll(',', '')}${m[2] ? `.${m[2]}` : ''}`)}
      decimals={decimals}
      {...(m[3] ? { suffix: m[3] } : {})}
    />
  );
}
