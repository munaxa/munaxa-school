'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useI18n } from '@/components/i18n-provider';
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, useToast } from '@munaxa/ui';
import { homeLocationApi, type HomeToReview } from '@/lib/home-location';

const DATE_LOCALE: Record<string, string> = { en: 'en-GB', ar: 'ar-JO' };

/**
 * Homes parents sent or moved from the Parent app (owner, 27 Dec 2026). A point with no school
 * point before waits here until the office accepts it; a move within 2 km is already in use and
 * only needs a look. Hidden when there is nothing to look at.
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

  async function accept(studentId: string) {
    try {
      await homeLocationApi.confirm(studentId);
      setRows((prev) => prev.filter((r) => r.studentId !== studentId));
      toast.success(t('transport.home.accepted'));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    }
  }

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
                    {r.home.confirmed
                      ? t('transport.homeReview.moved')
                      : t('transport.homeReview.waiting')}
                  </Badge>
                  <Link href={`/people/students/${r.studentId}?tab=transport`}>
                    <Button size="sm" variant="ghost">
                      {t('transport.live.show')}
                    </Button>
                  </Link>
                  {canEdit ? (
                    <Button size="sm" variant="outline" onClick={() => void accept(r.studentId)}>
                      {r.home.confirmed ? t('transport.home.markSeen') : t('transport.home.accept')}
                    </Button>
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
