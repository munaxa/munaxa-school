'use client';

import { useEffect, useState } from 'react';
import { useI18n } from './i18n-provider';
import { passkeysHref } from '@/lib/sign-in-rule';

/**
 * "Passkeys" beside Sign out (Identity ADR-0018): Identity's own page, where anyone who signs in
 * with Munaxa adds or removes theirs. Hidden where this deployment does not sign in with Munaxa.
 */
export function PasskeysLink() {
  const { t, locale } = useI18n();
  const [shown, setShown] = useState(false);

  useEffect(() => {
    let live = true;
    fetch('/api/v1/auth/identity/enabled', { credentials: 'same-origin' })
      .then((res) => (res.ok ? (res.json() as Promise<{ enabled?: unknown }>) : null))
      .then((body) => {
        if (live) setShown(body?.enabled === true);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);

  if (!shown) return null;
  return (
    <a
      href={passkeysHref(locale)}
      className="hidden h-9 items-center rounded-md border border-border px-3 text-xs font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground sm:flex"
    >
      {t('signInRule.passkeys')}
    </a>
  );
}
