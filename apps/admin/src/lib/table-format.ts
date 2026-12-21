/** Plain text helpers for School table cells (no React, safe on the server). */

/** Two letters from a person's name: first name and family name. */
export function initialsOf(first: string, last?: string): string {
  const a = first.trim()[0] ?? '';
  const b = (last ?? '').trim()[0] ?? '';
  return `${a}${b}`.toUpperCase() || '?';
}

/** A code such as FINANCIAL_ISSUE as plain words: "Financial issue". */
export function humanStatus(code: string | null | undefined): string {
  if (!code) return '—';
  const words = code.replace(/_/g, ' ').toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** A date as "1 Sep 2025" (Arabic month names on the Arabic screens). */
export function shortDate(value: string | null | undefined, locale = 'en'): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  // A bare day (2025-09-01) is that day everywhere, not midnight UTC moved into the viewer's zone.
  const timeZone = /^\d{4}-\d{2}-\d{2}$/.test(value) ? 'UTC' : undefined;
  if (locale === 'ar') {
    return date.toLocaleDateString('ar-JO-u-nu-latn', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      ...(timeZone ? { timeZone } : {}),
    });
  }
  // Built from parts: en-GB now writes "Sept", and the screens say "Sep".
  const part = (options: Intl.DateTimeFormatOptions) =>
    date.toLocaleDateString('en-US', { ...options, ...(timeZone ? { timeZone } : {}) });
  return `${part({ day: 'numeric' })} ${part({ month: 'short' })} ${part({ year: 'numeric' })}`;
}
