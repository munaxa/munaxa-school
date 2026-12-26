import type { ExamKind } from '@prisma/client';

/**
 * The exams a school can turn on for a grade, in the order a semester runs (owner, 26 Dec 2026):
 * first month exam, second month exam, participation marks, final exam. Each semester has the same.
 */
export const EXAM_KINDS: readonly ExamKind[] = [
  'FIRST_MONTH',
  'SECOND_MONTH',
  'PARTICIPATION',
  'FINAL',
] as const;

/** Saved as the mark's name, so lists and exports that read the name still make sense. */
export const EXAM_NAME_EN: Record<ExamKind, string> = {
  FIRST_MONTH: 'First month exam',
  SECOND_MONTH: 'Second month exam',
  PARTICIPATION: 'Participation marks',
  FINAL: 'Final exam',
};

/** Suggested marks for a grade that is being set up for the first time (20 + 20 + 20 + 40). */
export const DEFAULT_MAX_MARK: Record<ExamKind, number> = {
  FIRST_MONTH: 20,
  SECOND_MONTH: 20,
  PARTICIPATION: 20,
  FINAL: 40,
};

export function examOrder(kind: ExamKind | null | undefined): number {
  return kind ? EXAM_KINDS.indexOf(kind) : EXAM_KINDS.length;
}
