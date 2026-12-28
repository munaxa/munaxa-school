'use client';

import { useMemo } from 'react';
import { cn } from '@munaxa/ui';
import type { Section } from '@/lib/structure';
import { useI18n } from './i18n-provider';

/**
 * Pick a class by its card (owner, 28 Dec 2026: "not dropdown, maybe cards each grade on
 * level"): one row per grade, lowest grade first, and that grade's classes (A, B…) as cards.
 * The picked card is solid dark teal. Used by Attendance and the Timetable.
 */
export function ClassCards({
  sections,
  value,
  onChange,
  label,
}: {
  sections: Section[];
  value: string;
  onChange: (sectionId: string) => void;
  /** Read by screen readers for the whole group, e.g. "Classroom". */
  label: string;
}) {
  const { locale } = useI18n();
  const grades = useMemo(() => {
    const byGrade = new Map<string, { name: string; level: number; sections: Section[] }>();
    for (const s of sections) {
      const key = s.grade?.id ?? s.gradeId;
      const name = (locale === 'ar' ? s.grade?.nameAr : s.grade?.nameEn) || s.grade?.nameEn || '';
      const entry = byGrade.get(key) ?? { name, level: s.grade?.level ?? 0, sections: [] };
      entry.sections.push(s);
      byGrade.set(key, entry);
    }
    return [...byGrade.entries()]
      .map(([id, g]) => ({
        id,
        ...g,
        sections: g.sections.sort((a, b) => a.name.localeCompare(b.name)),
      }))
      .sort((a, b) => a.level - b.level || a.name.localeCompare(b.name));
  }, [sections, locale]);

  return (
    <div role="radiogroup" aria-label={label} className="space-y-2.5">
      {grades.map((g) => (
        <div key={g.id} className="flex flex-wrap items-center gap-2">
          <span className="w-28 shrink-0 text-sm font-semibold text-muted-foreground">
            {g.name}
          </span>
          {g.sections.map((s) => {
            const picked = s.id === value;
            return (
              <button
                key={s.id}
                type="button"
                role="radio"
                aria-checked={picked}
                aria-label={`${g.name} ${s.name}`}
                onClick={() => onChange(s.id)}
                className={cn('school-class-card', picked && 'school-class-card-picked')}
              >
                {s.name}
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );
}
