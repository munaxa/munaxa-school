'use client';

import { useEffect } from 'react';

/**
 * Column widths a person drags, like a spreadsheet's and like Work's tables (owner, 21 Dec 2026:
 * "Is the tables can extend the title like work's table does?").
 *
 * Every table on the page gets a thin handle on the end edge of each column title. Dragging it
 * makes the column wider or narrower, taking the space from the columns after it so the table
 * keeps its width; a double click gives the table back its own widths. It reads the page as drawn,
 * so every table has it without each screen opting in, and the widths last until the page is left.
 * A mouse or pen feature: the handle is hidden from assistive technology, and nothing is lost
 * without it, since the table still scrolls sideways. A column title that already has its own
 * resizer (a data grid column marked resizable) keeps that one, and the row-actions column (a
 * title with no visible words) is never squeezed, so its buttons stay whole.
 */

const HANDLE = 'school-col-handle';
/** The narrowest a column goes: room for a short word inside the cell's padding. */
const SMALLEST = 88;

const titlesOf = (table: HTMLTableElement): HTMLTableCellElement[] => [
  ...table.querySelectorAll<HTMLTableCellElement>(':scope > thead > tr > th'),
];

/** The column's own `<col>`, when the table sets widths there (the data grid does). */
const colOf = (table: HTMLTableElement, index: number): HTMLTableColElement | null =>
  table.querySelectorAll<HTMLTableColElement>(':scope > colgroup > col')[index] ?? null;

/** One width for the column, or none to give the column back its own. */
const setWidth = (table: HTMLTableElement, index: number, width: string): void => {
  const title = titlesOf(table)[index];
  if (title === undefined) return;
  for (const property of ['width', 'min-width', 'max-width']) {
    title.style.setProperty(property, width);
  }
  const col = colOf(table, index);
  if (col !== null) {
    if (col.dataset['ownWidth'] === undefined) col.dataset['ownWidth'] = col.style.width;
    col.style.width = width === '' ? (col.dataset['ownWidth'] ?? '') : width;
  }
};

/** A title with no visible words: the row-actions column. */
const isActions = (title: HTMLTableCellElement): boolean =>
  [...title.children].every(
    (child) => child.classList.contains('sr-only') || child.classList.contains(HANDLE),
  ) && (title.querySelector('.sr-only')?.textContent ?? '') === (title.textContent ?? '');

/** Pins every column at the width it has now, so the table keeps its width while one grows. */
const freeze = (table: HTMLTableElement): void => {
  if (table.getAttribute('data-columns-fixed') === 'true') return;
  const widths = titlesOf(table).map((title) => title.getBoundingClientRect().width);
  widths.forEach((width, index) => {
    setWidth(table, index, `${String(Math.round(width))}px`);
  });
  table.style.setProperty('table-layout', 'fixed');
  table.setAttribute('data-columns-fixed', 'true');
};

/**
 * Shares `amount` pixels out of the columns after the dragged one, none going below the smallest
 * width. Gives back the new widths.
 */
const shrink = (widths: readonly number[], amount: number): number[] => {
  const next = [...widths];
  let left = amount;
  while (left > 0.5) {
    const roomy = next
      .map((width, index) => ({ index, room: width - SMALLEST }))
      .filter((one) => one.room > 0.5);
    if (roomy.length === 0) break;
    const share = left / roomy.length;
    for (const { index, room } of roomy) {
      const taken = Math.min(room, share);
      next[index] = (next[index] ?? SMALLEST) - taken;
      left -= taken;
    }
  }
  return next;
};

const resizeFrom = (title: HTMLTableCellElement, event: PointerEvent): void => {
  const table = title.closest('table');
  if (table === null) return;
  const titles = titlesOf(table);
  const at = titles.indexOf(title);
  const after = titles
    .map((each, index) => ({ each, index }))
    .filter(({ each, index }) => index > at && !isActions(each));
  if (after.length === 0) return;
  event.preventDefault();
  freeze(table);
  const handle = event.currentTarget as HTMLElement;
  const startX = event.clientX;
  const startWidth = title.getBoundingClientRect().width;
  const afterWidths = after.map(({ each }) => each.getBoundingClientRect().width);
  const room = afterWidths.reduce((sum, width) => sum + Math.max(0, width - SMALLEST), 0);
  const backwards = getComputedStyle(title).direction === 'rtl';
  handle.setPointerCapture(event.pointerId);
  document.documentElement.classList.add('school-col-resizing');

  const move = (next: PointerEvent): void => {
    const wanted = (next.clientX - startX) * (backwards ? -1 : 1);
    // What the dragged column gains, the columns after it give; a column made narrower gives its
    // space to the one right after it.
    const moved = Math.min(Math.max(wanted, SMALLEST - startWidth), room);
    const widths =
      moved >= 0
        ? shrink(afterWidths, moved)
        : afterWidths.map((width, index) => (index === 0 ? width - moved : width));
    setWidth(table, at, `${String(Math.round(startWidth + moved))}px`);
    after.forEach(({ index }, position) => {
      setWidth(table, index, `${String(Math.round(widths[position] ?? SMALLEST))}px`);
    });
  };
  const stop = (): void => {
    handle.removeEventListener('pointermove', move);
    handle.removeEventListener('pointerup', stop);
    handle.removeEventListener('pointercancel', stop);
    document.documentElement.classList.remove('school-col-resizing');
  };
  handle.addEventListener('pointermove', move);
  handle.addEventListener('pointerup', stop);
  handle.addEventListener('pointercancel', stop);
};

/** A double click gives the whole table back its own column widths. */
const fit = (title: HTMLTableCellElement): void => {
  const table = title.closest('table');
  if (table === null) return;
  titlesOf(table).forEach((_, index) => {
    setWidth(table, index, '');
  });
  table.style.removeProperty('table-layout');
  table.removeAttribute('data-columns-fixed');
};

const addHandles = (page: HTMLElement): void => {
  for (const title of page.querySelectorAll<HTMLTableCellElement>('table > thead > tr > th')) {
    if (title.querySelector(`:scope > .${HANDLE}, [role='separator']`) !== null) continue;
    if (isActions(title)) continue;
    // The last column with words has nothing after it to take space from.
    const row = [...(title.parentElement?.children ?? [])];
    const later = row.slice(row.indexOf(title) + 1);
    if (!later.some((each) => each instanceof HTMLTableCellElement && !isActions(each))) continue;
    const handle = document.createElement('span');
    handle.className = HANDLE;
    handle.setAttribute('aria-hidden', 'true');
    handle.addEventListener('pointerdown', (event) => {
      resizeFrom(title, event);
    });
    handle.addEventListener('dblclick', () => {
      fit(title);
    });
    title.append(handle);
  }
};

/** Mounted once by the app shell; looks again whenever the page changes. */
export function ColumnResize({ pathname }: { pathname: string }) {
  useEffect(() => {
    const page = document.querySelector<HTMLElement>('.school-page');
    if (page === null) return undefined;
    addHandles(page);
    // A table that opens or loads later (a tab, a dialog, a client list) gets handles too.
    const watcher = new MutationObserver(() => {
      addHandles(page);
    });
    watcher.observe(page, { childList: true, subtree: true });
    return () => {
      watcher.disconnect();
    };
  }, [pathname]);
  return null;
}
