'use client';

import { useEffect, useState } from 'react';
import { Badge, Button, Dialog, Field, Input, Select, useToast } from '@munaxa/ui';
import { useI18n } from '@/components/i18n-provider';
import { usePrincipal } from '@/components/shell';
import { rolesApi, type RoleSummary } from '@/lib/roles';
import { usersApi, type AppAccessKind, type SetupCode, type SignInDelivery } from '@/lib/users';

/**
 * What a new account was told about signing in, shown once to the admin: the temporary School
 * password (families, or schools without Munaxa sign-in), or what Munaxa did with the invitation.
 */
export function SignInNotice({
  email,
  delivery,
  onDismiss,
}: {
  email: string | null;
  delivery: SignInDelivery;
  onDismiss: () => void;
}) {
  const { t } = useI18n();
  if (delivery.setupCode) {
    return <SetupCodeNotice code={delivery.setupCode} onDismiss={onDismiss} />;
  }
  if (delivery.munaxaWithoutEmail) {
    const added = delivery.munaxaWithoutEmail === 'added';
    return (
      <div
        role="status"
        className={`flex flex-wrap items-center justify-between gap-3 rounded-lg border p-4 text-sm ${
          added ? 'border-primary/40' : 'border-destructive/40'
        }`}
      >
        <p className="text-muted-foreground">
          {t(`appAccess.withoutEmail.${delivery.munaxaWithoutEmail}`)}
        </p>
        <Button variant="outline" size="sm" onClick={onDismiss}>
          {t('common.dismiss')}
        </Button>
      </div>
    );
  }
  if (delivery.munaxaInvitation) {
    const sent =
      delivery.munaxaInvitation === 'invited' || delivery.munaxaInvitation === 'reinvited';
    return (
      <div
        role="status"
        className={`flex flex-wrap items-center justify-between gap-3 rounded-lg border p-4 text-sm ${
          sent ? 'border-primary/40' : 'border-destructive/40'
        }`}
      >
        <div>
          <p className="font-medium">
            {t('appAccess.munaxaFor')} {email ?? t('users.noEmail')}
          </p>
          <p className="text-muted-foreground">
            {t(`appAccess.invitation.${delivery.munaxaInvitation}`)}
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={onDismiss}>
          {t('common.dismiss')}
        </Button>
      </div>
    );
  }
  if (!delivery.temporaryPassword) return null;
  return (
    <div
      role="status"
      className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-primary/40 p-4 text-sm"
    >
      <div>
        <p className="font-medium">
          {t('users.tempPasswordFor')} {email ?? t('users.noEmail')}
        </p>
        <p className="text-muted-foreground">
          {delivery.emailed ? t('users.tempPasswordEmailed') : t('users.tempPasswordShare')}
        </p>
      </div>
      <div className="flex items-center gap-2">
        <code className="rounded-md bg-secondary px-3 py-1.5 font-mono text-sm">
          {delivery.temporaryPassword}
        </code>
        <Button variant="outline" size="sm" onClick={onDismiss}>
          {t('common.dismiss')}
        </Button>
      </div>
    </div>
  );
}

/**
 * A one-time setup code for staff with no email (Identity ADR-0015), shown once: the organisation
 * and number they type with it, and a reminder to check it is really them first.
 */
function SetupCodeNotice({ code, onDismiss }: { code: SetupCode; onDismiss: () => void }) {
  const { t } = useI18n();
  const rows: Array<[string, string]> = [
    [t('users.setupCodeOrganisation'), code.organisation],
    [t('users.setupCodeNumber'), code.employeeNumber],
    [t('users.setupCodeCode'), code.code],
    [t('users.setupCodeUntil'), new Date(code.expiresAt).toLocaleString('en-GB')],
  ];
  return (
    <div role="status" className="space-y-3 rounded-lg border border-primary/40 p-4 text-sm">
      <p className="font-medium">{t('users.setupCodeCheck')}</p>
      <p className="text-muted-foreground">{t('users.setupCodeTell')}</p>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
        {rows.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-muted-foreground">{label}</dt>
            <dd>
              <bdi dir="ltr" className="font-mono">
                {value}
              </bdi>
            </dd>
          </div>
        ))}
      </dl>
      <div className="flex justify-end">
        <Button variant="outline" size="sm" onClick={onDismiss}>
          {t('common.dismiss')}
        </Button>
      </div>
    </div>
  );
}

/**
 * "Give app access" for a parent, a student or a staff member: finds or creates their School
 * account and connects it to this record, which is what the parent app, the student app, the
 * teacher app and staff self-service look people up by. Shows "Has app access" once connected.
 */
export function AppAccessButton({
  kind,
  recordId,
  hasAccess,
  defaultEmail,
  askRole = false,
  employeeNumber,
  onGranted,
}: {
  kind: AppAccessKind;
  recordId: string;
  hasAccess: boolean;
  defaultEmail?: string | null | undefined;
  /** Staff: offer a role. Left empty, a teacher gets the Teacher role. */
  askRole?: boolean;
  /** Staff: their employee number, so they can be given access with no email (ADR, 2 Dec 2026). */
  employeeNumber?: string | null | undefined;
  onGranted?: (userId: string) => void;
}) {
  const { t } = useI18n();
  const toast = useToast();
  // Giving access creates or changes accounts: user administration only.
  const canGrant = usePrincipal().permissions.includes('user:manage');
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState(defaultEmail ?? '');
  const [roleId, setRoleId] = useState('');
  const [withoutEmail, setWithoutEmail] = useState(false);
  const [roles, setRoles] = useState<RoleSummary[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ email: string | null; delivery: SignInDelivery } | null>(
    null,
  );
  const [granted, setGranted] = useState(hasAccess);

  useEffect(() => setGranted(hasAccess), [hasAccess]);
  useEffect(() => {
    if (!open || !askRole || roles.length > 0) return;
    rolesApi
      .list()
      .then((all) => setRoles(all.filter((r) => r.key !== 'Parent' && r.key !== 'Student')))
      .catch(() => setRoles([]));
  }, [open, askRole, roles.length]);

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      const res = await usersApi.grantAppAccess(kind, recordId, {
        ...(withoutEmail ? { withoutEmail: true } : email.trim() ? { email: email.trim() } : {}),
        ...(roleId ? { roleIds: [roleId] } : {}),
      });
      setGranted(true);
      setOpen(false);
      if (res.temporaryPassword || res.munaxaInvitation || res.munaxaWithoutEmail) {
        setResult({ email: res.email, delivery: res });
      } else {
        toast.success(t('appAccess.linked'));
      }
      onGranted?.(res.userId);
    } catch (e) {
      setError(e instanceof Error ? e.message : t('appAccess.failed'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {granted ? (
        <Badge tone="success" className="whitespace-nowrap">
          {t('appAccess.hasAccess')}
        </Badge>
      ) : !canGrant ? null : (
        <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
          {t('appAccess.give')}
        </Button>
      )}
      {result ? (
        <Dialog
          open
          onClose={() => setResult(null)}
          title={t('appAccess.doneTitle')}
          className="max-w-lg"
        >
          <SignInNotice
            email={result.email}
            delivery={result.delivery}
            onDismiss={() => setResult(null)}
          />
        </Dialog>
      ) : null}
      {open ? (
        <Dialog
          open
          onClose={() => setOpen(false)}
          title={t('appAccess.give')}
          className="max-w-md"
          footer={
            <div className="flex w-full justify-end gap-2">
              <Button variant="outline" size="sm" onClick={() => setOpen(false)}>
                {t('common.cancel')}
              </Button>
              <Button
                size="sm"
                onClick={() => void submit()}
                disabled={busy || (!withoutEmail && !email.trim())}
              >
                {busy ? t('common.saving') : t('appAccess.give')}
              </Button>
            </div>
          }
        >
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">{t(`appAccess.explain.${kind}`)}</p>
            {askRole ? (
              <div className="space-y-1">
                <label className="flex items-start gap-2 text-sm">
                  <input
                    type="checkbox"
                    className="mt-1"
                    checked={withoutEmail}
                    disabled={!employeeNumber}
                    onChange={(e) => setWithoutEmail(e.target.checked)}
                  />
                  <span>
                    {t('appAccess.noEmailChoice').replace('{number}', employeeNumber ?? '')}
                  </span>
                </label>
                <p className="text-xs text-muted-foreground">
                  {employeeNumber ? t('appAccess.noEmailHint') : t('appAccess.noNumber')}
                </p>
              </div>
            ) : null}
            {withoutEmail ? null : (
              <Field label={t('common.email')}>
                <Input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  autoComplete="off"
                />
              </Field>
            )}
            {askRole ? (
              <Field label={t('appAccess.role')}>
                <Select value={roleId} onChange={(e) => setRoleId(e.target.value)}>
                  <option value="">{t('appAccess.roleTeacherDefault')}</option>
                  {roles.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.nameEn || r.key}
                    </option>
                  ))}
                </Select>
              </Field>
            ) : null}
            {error ? (
              <p className="text-sm text-destructive" role="alert">
                {error}
              </p>
            ) : null}
          </div>
        </Dialog>
      ) : null}
    </>
  );
}
