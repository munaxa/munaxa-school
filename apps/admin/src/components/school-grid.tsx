'use client';

/*
 * School's list grid: the platform DataGrid with Work's table footer (owner, 21 Dec 2026: "Dont
 * forget the page number inside the table, why dont you copy the work's tables specs?").
 *
 * The grid keeps its sorting, searching, column picker and keyboard. This wrapper holds the grid's
 * state so it can draw the footer itself: "Showing 1–25 of 412" and numbered page buttons, joined
 * to the bottom of the table panel (globals.css `.school-grid`), in place of the grid's own
 * "Previous / Page 1 / 2 / Next" line under the panel. The counts come from the platform's own
 * `useDataGrid`, fed the same rows, columns and state, so they always match what the grid shows.
 */

import { useState, type ReactNode } from 'react';
import {
  DataGrid,
  DEFAULT_STATE,
  useDataGrid,
  type DataGridProps,
  type DataGridState,
} from '@munaxa/ui';
import { ChevronLeft, ChevronRight } from '@munaxa/platform/icons';
import { useI18n } from './i18n-provider';

/** The pages to offer: 1, the open page and its neighbours, the last; `0` marks a gap. */
export function pageWindow(current: number, pages: number): number[] {
  const wanted = new Set([1, pages, current - 1, current, current + 1]);
  const kept = [...wanted].filter((page) => page >= 1 && page <= pages).sort((a, b) => a - b);
  return kept.flatMap((page, index) => {
    const before = kept[index - 1];
    return before !== undefined && page - before > 1 ? [0, page] : [page];
  });
}

const BOX =
  'inline-flex size-9 items-center justify-center rounded-lg border text-sm font-semibold transition-colors';

function Step({
  label,
  disabled,
  onClick,
  children,
}: {
  label: string;
  disabled: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className={`${BOX} border-border bg-card hover:bg-muted disabled:pointer-events-none disabled:opacity-40`}
    >
      {children}
    </button>
  );
}

/** "Showing 1–25 of 412" and the page buttons, at the foot of the table panel. */
function GridPager({
  page,
  pages,
  pageSize,
  total,
  onPage,
}: {
  page: number;
  pages: number;
  pageSize: number;
  total: number;
  onPage: (page: number) => void;
}) {
  const { t } = useI18n();
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);
  const showing = t('table.showing')
    .replace('{from}', String(from))
    .replace('{to}', String(to))
    .replace('{total}', String(total));
  return (
    <nav aria-label={t('table.pages')} className="school-pager">
      <p role="status" aria-live="polite" className="text-sm text-muted-foreground">
        {showing}
      </p>
      {pages <= 1 ? null : (
        <ul className="flex flex-wrap items-center gap-1.5">
          <li>
            <Step
              label={t('common.previous')}
              disabled={page <= 1}
              onClick={() => onPage(page - 1)}
            >
              <ChevronLeft aria-hidden="true" className="size-4 rtl:-scale-x-100" />
            </Step>
          </li>
          {pageWindow(page, pages).map((each, index) => (
            <li key={each === 0 ? `gap-${String(index)}` : each}>
              {each === 0 ? (
                <span aria-hidden="true" className="px-1 text-muted-foreground">
                  …
                </span>
              ) : each === page ? (
                <span
                  aria-current="page"
                  className={`${BOX} border-primary bg-primary text-primary-foreground`}
                >
                  <bdi>{each}</bdi>
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => onPage(each)}
                  className={`${BOX} border-border bg-card hover:bg-muted`}
                >
                  <bdi>{each}</bdi>
                </button>
              )}
            </li>
          ))}
          <li>
            <Step
              label={t('common.next')}
              disabled={page >= pages}
              onClick={() => onPage(page + 1)}
            >
              <ChevronRight aria-hidden="true" className="size-4 rtl:-scale-x-100" />
            </Step>
          </li>
        </ul>
      )}
    </nav>
  );
}

/** The DataGrid with Work's footer: use it wherever a School screen lists rows. */
export function SchoolGrid<T>(props: DataGridProps<T>) {
  const { rows, columns, getRowId, defaultState, locale } = props;
  const [state, setState] = useState<DataGridState>(() => ({
    ...DEFAULT_STATE,
    hiddenColumns: columns.filter((column) => column.defaultHidden).map((column) => column.id),
    ...defaultState,
  }));
  // The same counting the grid does, from the same inputs.
  const api = useDataGrid({
    rows,
    columns,
    getRowId,
    state,
    onStateChange: setState,
    ...(locale === undefined ? {} : { locale }),
  });
  // A shorter list (a filter, a delete) never leaves the grid on a page that no longer exists.
  const page = Math.min(state.page, api.pageCount);
  return (
    <div className="school-grid">
      <DataGrid {...props} state={{ ...state, page }} onStateChange={setState} />
      {props.loading ? null : (
        <GridPager
          page={page}
          pages={api.pageCount}
          pageSize={state.pageSize}
          total={api.filteredCount}
          onPage={(next) => setState({ ...state, page: next })}
        />
      )}
    </div>
  );
}
