'use client';

import { useCallback, useEffect, useState } from 'react';
import { Shell } from '@/components/shell';
import { Button, Spinner, useToast } from '@munaxa/ui';
import { useI18n } from '@/components/i18n-provider';
import {
  passkeysHref,
  signInRuleApi,
  type PasswordRule,
  type SignInRuleView,
} from '@/lib/sign-in-rule';

/**
 * Settings > Sign-in and passkeys (owner, 14 Dec 2026; Identity ADR-0018, School ADR-0004).
 * "Admins and HR only" is Work's choice (School's roles are not known to Munaxa by name); it is
 * listed here only when the company already chose it in Work.
 */
export default function SignInSettingsPage() {
  const toast = useToast();
  const { t, locale } = useI18n();
  const [view, setView] = useState<SignInRuleView | null>(null);
  const [choice, setChoice] = useState<PasswordRule>('everyone');
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      const loaded = await signInRuleApi.get();
      setView(loaded);
      if (loaded.available) setChoice(loaded.passwordRule);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t('signInRule.loadFailed'));
    }
  }, [toast, t]);

  useEffect(() => {
    void load();
  }, [load]);

  async function save() {
    if (choice !== 'everyone' && !window.confirm(t('signInRule.confirm'))) return;
    setSaving(true);
    try {
      const saved = await signInRuleApi.set(choice);
      setView(saved);
      toast.success(t('signInRule.saved'));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t('signInRule.saveFailed'));
    } finally {
      setSaving(false);
    }
  }

  if (view === null) {
    return (
      <Shell>
        <Spinner />
      </Shell>
    );
  }
  const rules: PasswordRule[] =
    view.available && view.passwordRule === 'admins-and-hr'
      ? ['everyone', 'admins-and-hr', 'passkey-holders']
      : ['everyone', 'passkey-holders'];

  return (
    <Shell>
      <div className="w-full space-y-6">
        <div>
          <h1 className="font-display text-2xl font-semibold">{t('signInRule.title')}</h1>
          <p className="text-sm text-muted-foreground">{t('signInRule.subtitle')}</p>
        </div>
        {!view.available ? (
          <p className="text-sm text-muted-foreground">{t('signInRule.unavailable')}</p>
        ) : (
          <section className="school-panel space-y-4 p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-lg font-semibold">{t('signInRule.question')}</h2>
            </div>
            <div className="space-y-4">
              <p className="text-sm">
                {t('signInRule.counts')
                  .replace('{with}', String(view.peopleWithPasskey))
                  .replace('{people}', String(view.people))}
              </p>
              <fieldset className="space-y-3" disabled={saving || !view.passkeysAvailable}>
                {rules.map((rule) => (
                  <label
                    key={rule}
                    className="flex cursor-pointer gap-3 rounded-lg border border-border p-3"
                  >
                    <input
                      type="radio"
                      name="passwordRule"
                      value={rule}
                      checked={choice === rule}
                      onChange={() => setChoice(rule)}
                    />
                    <span>
                      <span className="block text-sm font-medium">{t(`signInRule.${rule}`)}</span>
                      <span className="block text-xs text-muted-foreground">
                        {t(`signInRule.${rule}Hint`)}
                      </span>
                    </span>
                  </label>
                ))}
              </fieldset>
              {view.passkeysAvailable ? null : (
                <p className="text-xs text-muted-foreground">{t('signInRule.passkeysOff')}</p>
              )}
              <p className="text-xs text-muted-foreground">{t('signInRule.note')}</p>
              <div className="flex flex-wrap items-center gap-3">
                <Button
                  onClick={() => void save()}
                  disabled={saving || choice === view.passwordRule || !view.passkeysAvailable}
                >
                  {t('signInRule.save')}
                </Button>
                <a className="text-sm text-primary underline" href={passkeysHref(locale)}>
                  {t('signInRule.ownPasskeys')}
                </a>
              </div>
            </div>
          </section>
        )}
      </div>
    </Shell>
  );
}
