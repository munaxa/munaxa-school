'use client';

import type { Route } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { Button, cn } from '@munaxa/ui';
import { useI18n } from '@/components/i18n-provider';

/**
 * The common page parts of School's list pages (owner, 22 Dec 2026): a calm title, the list in a
 * table, and the add/change form in a side panel beside it with Save and Cancel.
 */

export function PageTitle({
  title,
  subtitle,
  back,
  actions,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  back?: { href: Route; label: ReactNode };
  actions?: ReactNode;
}) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-4">
      <div>
        {back ? (
          <Link
            href={back.href}
            className="text-muted-foreground hover:text-primary-strong mb-1 inline-block text-sm"
          >
            <span aria-hidden className="inline-block rtl:-scale-x-100">
              ←
            </span>{' '}
            {back.label}
          </Link>
        ) : null}
        <h1 className="font-display text-2xl font-semibold">{title}</h1>
        {subtitle ? <p className="text-muted-foreground text-sm">{subtitle}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </header>
  );
}

/** The table on one side and, when given, the side panel on the other. */
export function WithSidePanel({ panel, children }: { panel?: ReactNode; children: ReactNode }) {
  return (
    <div
      className={cn(
        'grid items-start gap-5',
        panel ? 'lg:grid-cols-[minmax(0,1fr)_22rem]' : undefined,
      )}
    >
      <div className="min-w-0 space-y-3">{children}</div>
      {panel}
    </div>
  );
}

/** A side panel form with its title and Save (or Add) and Cancel. */
export function SideForm({
  title,
  onSubmit,
  onCancel,
  submitLabel,
  busy,
  disabled,
  children,
}: {
  title: ReactNode;
  onSubmit: () => void;
  onCancel: () => void;
  submitLabel: ReactNode;
  busy?: boolean;
  disabled?: boolean;
  children: ReactNode;
}) {
  const { t } = useI18n();
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit();
      }}
      className="school-panel space-y-3 p-5 lg:sticky lg:top-4"
    >
      <h3 className="text-lg font-semibold">{title}</h3>
      {children}
      <div className="flex gap-2 pt-1">
        <Button type="submit" className="flex-1" disabled={busy || disabled}>
          {submitLabel}
        </Button>
        <Button type="button" variant="outline" onClick={onCancel} disabled={busy}>
          {t('common.cancel')}
        </Button>
      </div>
    </form>
  );
}

/** The panel that holds a table. */
export function TablePanel({ children }: { children: ReactNode }) {
  return <div className="school-panel p-3">{children}</div>;
}
