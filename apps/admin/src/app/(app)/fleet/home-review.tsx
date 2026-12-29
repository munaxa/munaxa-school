'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useI18n } from '@/components/i18n-provider';
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, useToast } from '@munaxa/ui';
import { homeLocationApi, type HomeToReview } from '@/lib/home-location';

const DATE_LOCALE: Record<string, string> = { en: 'en-GB', ar: 'ar-JO' };

/**
 * Homes parents asked to set or move from the Parent app. Every change waits here (owner, 29 Dec
 * 2026): the driver keeps the old place until the office approves. Each row says how far the asked
 * place is from the home in use; the student's Transport tab shows both on the map. Hidden when
 * there is nothing to look at.
 */
export function HomeReview({ canEdit }: { canEdit: boolean }) {
  const { t, locale } = useI18n();
  const toast = useToast();
  const [rows, setRows] = useState<HomeToReview[]>([]);

  useEffect(() => {
    let active = true;
    homeLocationApi
      .review()
      .then((r) => active && setRows(r))
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  const date = useMemo(
    () =>
      new Intl.DateTimeFormat(DATE_LOCALE[locale] ?? 'en-GB', {
        day: 'numeric',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
      }),
    [locale],
  );

  if (rows.length === 0) return null;

  async function decide(row: HomeToReview, approve: boolean) {
    const at = row.home.pending?.requestedAt ?? row.home.parentChangedAt;
    try {
      if (approve) await homeLocationApi.confirm(row.studentId, at);
      else await homeLocationApi.refuse(row.studentId, at);
      setRows((prev) => prev.filter((r) => r.studentId !== row.studentId));
      toast.success(t(approve ? 'transport.home.accepted' : 'transport.home.refused'));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    }
  }

  const km = (m: number) =>
    new Intl.NumberFormat(DATE_LOCALE[locale] ?? 'en-GB', { maximumFractionDigits: 1 }).format(
      m / 1000,
    );

  return (
    <Card className="mb-4">
      <CardHeader className="pb-2">
        <CardTitle className="text-base">
          {t('transport.homeReview.title').replace('{n}', String(rows.length))}
        </CardTitle>
        <p className="text-sm text-muted-foreground">{t('transport.homeReview.help')}</p>
      </CardHeader>
      <CardContent>
        <ul className="divide-y rounded-lg border">
          {rows.map((r) => {
            const name =
              locale === 'ar' && r.student.firstNameAr
                ? `${r.student.firstNameAr} ${r.student.lastNameAr}`
                : `${r.student.firstNameEn} ${r.student.lastNameEn}`;
            return (
              <li
                key={r.studentId}
                className="flex flex-wrap items-center justify-between gap-2 p-2 text-sm"
              >
                <span className="min-w-0">
                  <span className="font-medium">{name}</span>
                  {r.home.parentChangedAt ? (
                    <span className="block text-xs text-muted-foreground">
                      {date.format(new Date(r.home.parentChangedAt))}
                    </span>
                  ) : null}
                </span>
                <span className="flex shrink-0 items-center gap-2">
                  <Badge tone="warning">
                    {!r.home.confirmed
                      ? t('transport.homeReview.first')
                      : r.home.pending?.metres != null
                        ? t('transport.homeReview.moveBy').replace(
                            '{km}',
                            km(r.home.pending.metres),
                          )
                        : t('transport.homeReview.moved')}
                  </Badge>
                  <Link href={`/people/students/${r.studentId}?tab=transport`}>
                    <Button size="sm" variant="ghost">
                      {t('transport.live.show')}
                    </Button>
                  </Link>
                  {canEdit && r.home.confirmed && !r.home.pending ? (
                    // A move from before every change waited: already in use, only seen.
                    <Button size="sm" variant="outline" onClick={() => void decide(r, true)}>
                      {t('transport.home.markSeen')}
                    </Button>
                  ) : canEdit ? (
                    <>
                      <Button size="sm" onClick={() => void decide(r, true)}>
                        {t('transport.homeReview.approve')}
                      </Button>
                      <Button size="sm" variant="outline" onClick={() => void decide(r, false)}>
                        {t('transport.homeReview.refuse')}
                      </Button>
                    </>
                  ) : null}
                </span>
              </li>
            );
          })}
        </ul>
      </CardContent>
    </Card>
  );
}
