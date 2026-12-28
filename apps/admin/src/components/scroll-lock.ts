'use client';

import { useEffect } from 'react';

let locks = 0;
let saved = '';

/**
 * Keeps the page behind a pop-up still while the pop-up is open (owner, 28 Dec 2026: scrolling
 * inside the parent profile scrolled the page under it). Counted, so a pop-up opened from another
 * pop-up (Edit parent over the parent profile) unlocks only when the last one closes.
 */
export function useScrollLock(active = true): void {
  useEffect(() => {
    if (!active) return;
    const root = document.documentElement;
    if (locks === 0) {
      saved = root.style.overflow;
      root.style.overflow = 'hidden';
    }
    locks += 1;
    return () => {
      locks -= 1;
      if (locks === 0) root.style.overflow = saved;
    };
  }, [active]);
}
