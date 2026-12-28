'use client';

import { useEffect, useId, type FormEvent, type ReactNode } from 'react';
import { cn } from '@munaxa/ui';
import { useI18n } from './i18n-provider';
import { useScrollLock } from './scroll-lock';

/**
 * The side panel of School's lists (owner OK, 28 Dec 2026): opens at the edge of the page beside
 * the table instead of a pop-up window, with a dark teal header (initials, name, one line under
 * it), a body that scrolls on its own, and the buttons fixed at the bottom. The page behind does
 * not scroll while it is open, and Escape or a click beside it closes it.
 */
export function SideSheet({
  title,
  subtitle,
  initials,
  onClose,
  footer,
  onSubmit,
  wide,
  children,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  initials?: string;
  onClose: () => void;
  footer?: ReactNode;
  /** Makes the panel a form: the footer's submit button sends it. */
  onSubmit?: (e: FormEvent<HTMLFormElement>) => void;
  /** Forms with many fields get more room. */
  wide?: boolean;
  children: ReactNode;
}) {
  const { t } = useI18n();
  const titleId = useId();
  useScrollLock();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const inner = (
    <>
      <header className="school-sheet-head">
        {initials ? (
          <span aria-hidden="true" className="school-sheet-initials">
            {initials}
          </span>
        ) : null}
        <div className="min-w-0 flex-1">
          <h2 id={titleId} className="truncate font-display text-xl font-semibold">
            {title}
          </h2>
          {subtitle ? <div className="school-sheet-sub">{subtitle}</div> : null}
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label={t('common.close')}
          className="school-sheet-close"
        >
          ✕
        </button>
      </header>
      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain px-6 py-5">
        {children}
      </div>
      {footer ? <footer className="school-sheet-foot">{footer}</footer> : null}
    </>
  );

  const panelClass = cn(
    'school-sheet relative flex h-full w-full flex-col bg-card shadow-card',
    wide ? 'max-w-3xl' : 'max-w-xl',
  );

  return (
    <div className="fixed inset-0 z-modal flex justify-end">
      <div className="absolute inset-0 bg-foreground/40" onClick={onClose} aria-hidden="true" />
      {onSubmit ? (
        <form
          onSubmit={onSubmit}
          className={panelClass}
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
        >
          {inner}
        </form>
      ) : (
        <div className={panelClass} role="dialog" aria-modal="true" aria-labelledby={titleId}>
          {inner}
        </div>
      )}
    </div>
  );
}

/** One label and value line inside a side panel. */
export function SheetFact({ label, value }: { label: ReactNode; value: ReactNode }) {
  return (
    <div className="school-sheet-fact">
      <span>{label}</span>
      <b>{value}</b>
    </div>
  );
}
