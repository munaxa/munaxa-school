'use client';

/*
 * The pieces every School table row is made of (owner, 21 Dec 2026: one table look on every screen,
 * like Work). A person is initials, a name and one quiet line under it; a row ends in one "Open →"
 * and, where there is more to do, a "•••" menu; a status is a soft pill in plain words; a date reads
 * "1 Sep 2025". The header band, panel and row lines come from globals.css, not from here.
 */

import Link from 'next/link';
import type { Route } from 'next';
import type { ReactNode } from 'react';
import { ArrowRight, MoreHorizontal } from '@munaxa/platform/icons';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@munaxa/ui';

export { humanStatus, initialsOf, shortDate } from '@/lib/table-format';

/** Initials, a name and one quiet line (Arabic name, employee number) under it. */
export function PersonCell({
  initials,
  name,
  sub,
  subDir,
  href,
  onOpen,
}: {
  initials: string;
  name: ReactNode;
  sub?: ReactNode;
  subDir?: 'rtl' | 'ltr' | 'auto';
  href?: Route;
  onOpen?: () => void;
}) {
  const nameClass =
    'block truncate text-start font-semibold text-foreground hover:text-primary-strong hover:underline';
  return (
    <span className="flex min-w-0 items-center gap-3">
      <span aria-hidden="true" className="school-initials">
        {initials}
      </span>
      <span className="min-w-0">
        {href ? (
          <Link href={href} className={nameClass}>
            {name}
          </Link>
        ) : onOpen ? (
          <button type="button" className={nameClass} onClick={onOpen}>
            {name}
          </button>
        ) : (
          <span className="block truncate font-semibold text-foreground">{name}</span>
        )}
        {sub ? (
          <span className="block truncate text-xs text-muted-foreground">
            {/* The Arabic name keeps its own direction but lines up under the name. */}
            <bdi dir={subDir}>{sub}</bdi>
          </span>
        ) : null}
      </span>
    </span>
  );
}

/** The one way into a row: an "Open →" button (owner, 21 Dec). */
export function OpenLink({
  label,
  href,
  onClick,
}: {
  label: string;
  href?: Route;
  onClick?: () => void;
}) {
  const body = (
    <>
      {label}
      <ArrowRight aria-hidden="true" className="size-4 rtl:-scale-x-100" />
    </>
  );
  const className =
    'inline-flex h-8 items-center gap-1.5 rounded-lg border border-primary/25 bg-primary/5 px-3 text-sm font-semibold text-primary-strong transition-colors hover:bg-primary/10';
  return href ? (
    <Link href={href} className={className}>
      {body}
    </Link>
  ) : (
    <button
      type="button"
      className={className}
      onClick={(event) => {
        // A row that opens on click holds this link too: open once, not twice.
        event.stopPropagation();
        onClick?.();
      }}
    >
      {body}
    </button>
  );
}

export type RowMenuItem = { label: string; onSelect: () => void; destructive?: boolean };

/** The row's other actions (Change, Delete…) behind one "•••" button. */
export function RowMenu({ label, items }: { label: string; items: RowMenuItem[] }) {
  if (items.length === 0) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={label}
        title={label}
        className="flex h-8 w-8 items-center justify-center rounded-lg border border-border text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
      >
        <MoreHorizontal aria-hidden="true" className="size-5" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {items.map((item) => (
          <DropdownMenuItem
            key={item.label}
            destructive={item.destructive ?? false}
            onSelect={item.onSelect}
          >
            {item.label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** "Open →" then the "•••" menu, at the end of a row. */
export function RowEnd({ children }: { children: ReactNode }) {
  return <span className="flex items-center justify-end gap-1">{children}</span>;
}
