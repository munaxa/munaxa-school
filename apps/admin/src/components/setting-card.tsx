'use client';

import { useEffect, useId, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Button, Switch } from '@munaxa/ui';
import { useI18n } from './i18n-provider';

/**
 * Settings pages (owner OK, 28 Dec 2026): one light teal card per setting, with a plain name, one
 * line saying what it changes, and its control. A switch sits beside the words; any other control
 * goes under them.
 */
export function SettingCard({
  title,
  help,
  children,
}: {
  title: ReactNode;
  help?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="school-setting">
      <h2 className="school-setting-title">{title}</h2>
      {help ? <p className="school-setting-help">{help}</p> : null}
      <div className="mt-3">{children}</div>
    </section>
  );
}

/** A setting that is simply on or off. */
export function SettingSwitch({
  title,
  help,
  checked,
  disabled,
  onChange,
}: {
  title: ReactNode;
  help?: ReactNode;
  checked: boolean;
  disabled?: boolean;
  onChange: (next: boolean) => void;
}) {
  const id = useId();
  return (
    <section className="school-setting school-setting-row">
      <div className="min-w-0 flex-1">
        <h2 id={id} className="school-setting-title">
          {title}
        </h2>
        {help ? <p className="school-setting-help">{help}</p> : null}
      </div>
      <Switch
        checked={checked}
        disabled={disabled ?? false}
        aria-labelledby={id}
        onCheckedChange={onChange}
      />
    </section>
  );
}

/** The Save bar: shows only when something changed, fixed at the bottom of the window. */
export function SaveBar({
  dirty,
  busy,
  disabled,
  onSave,
  onCancel,
}: {
  dirty: boolean;
  busy: boolean;
  disabled?: boolean;
  onSave: () => void;
  onCancel: () => void;
}) {
  const { t } = useI18n();
  // Drawn on the page body, so no moving parent can shift a bar that is fixed to the window.
  const [host, setHost] = useState<HTMLElement | null>(null);
  useEffect(() => setHost(document.body), []);
  if (!dirty || !host) return null;
  return createPortal(
    <div className="school-setting-savebar" role="region" aria-label={t('settingsCards.unsaved')}>
      <span className="flex-1">{t('settingsCards.unsaved')}</span>
      <Button
        type="button"
        className="school-setting-savebar-save"
        onClick={onSave}
        disabled={busy || (disabled ?? false)}
      >
        {busy ? t('common.saving') : t('common.save')}
      </Button>
      <Button
        type="button"
        variant="outline"
        className="school-setting-savebar-cancel"
        onClick={onCancel}
        disabled={busy}
      >
        {t('common.cancel')}
      </Button>
    </div>,
    host,
  );
}
