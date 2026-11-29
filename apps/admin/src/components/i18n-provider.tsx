'use client';

import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { getMessages } from '@school/i18n';
import { LocaleProvider } from '@munaxa/ui';
import { DEFAULT_LOCALE, directionForLocale, type Locale } from '@/lib/i18n';

const LOCALE_KEY = 'munaxa.locale';

/**
 * BCP-47 tag for the Platform date engine, keyed to Munaxa's market: dates day before month, as
 * Jordan writes them, in both languages, rather than whatever region the visitor's browser reports.
 */
// en-JO has no data of its own in ICU and falls back to US month-first dates (walkthrough M-1):
// en-GB gives day-first dates, as Jordan writes them.
const DATE_LOCALE: Record<Locale, string> = { en: 'en-GB', ar: 'ar-JO' };
/** The Jordanian school week starts on Sunday (walkthrough L-9). */
const WEEK_STARTS_ON = 0;

interface I18nApi {
  locale: Locale;
  setLocale: (l: Locale) => void;
  /** Translate a dot-path key (e.g. "nav.finance"); falls back to the key when missing. */
  t: (path: string) => string;
}

const I18nContext = createContext<I18nApi | null>(null);

export function useI18n(): I18nApi {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error('useI18n must be used within <I18nProvider>');
  return ctx;
}

function resolve(obj: unknown, path: string): string {
  const val = path
    .split('.')
    .reduce<unknown>(
      (acc, k) =>
        acc && typeof acc === 'object' ? (acc as Record<string, unknown>)[k] : undefined,
      obj,
    );
  return typeof val === 'string' ? val : path;
}

function applyLocale(locale: Locale) {
  const el = document.documentElement;
  el.lang = locale;
  el.dir = directionForLocale(locale);
}

/**
 * Client i18n provider. Holds the active locale (persisted), applies dir/lang to <html>, and
 * exposes `t()` from the @school/i18n catalog. Switching locale re-renders the tree, so all
 * translated strings + text direction update together.
 */
export function I18nProvider({ children }: { children: React.ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(DEFAULT_LOCALE);

  useEffect(() => {
    const saved = (localStorage.getItem(LOCALE_KEY) as Locale | null) ?? DEFAULT_LOCALE;
    setLocaleState(saved);
    applyLocale(saved);
  }, []);

  const setLocale = useCallback((l: Locale) => {
    setLocaleState(l);
    localStorage.setItem(LOCALE_KEY, l);
    applyLocale(l);
  }, []);

  const messages = getMessages(locale);
  const t = useCallback((path: string) => resolve(messages, path), [messages]);

  return (
    <I18nContext.Provider value={{ locale, setLocale, t }}>
      {/*
        Every Platform date control below resolves its locale, direction and week start from here,
        so a date reads the same way — and parses the same way — on every screen, in whichever
        language the user has chosen.
      */}
      <LocaleProvider
        locale={DATE_LOCALE[locale]}
        direction={directionForLocale(locale)}
        weekStartsOn={WEEK_STARTS_ON}
      >
        {children}
      </LocaleProvider>
    </I18nContext.Provider>
  );
}
