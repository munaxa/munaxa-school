import type { StudentStatus } from '@prisma/client';
import type { TxClient } from '../../prisma/tenant.helpers';
import { deriveStudentStatus } from './enrollment-lifecycle.logic';

/**
 * Recompute the DEPRECATED Student.status shim (read-through cache, never authoritative) from all of
 * the student's enrollments and write it, inside the caller's transaction. Every change to an
 * enrollment's status must call this, or the student keeps showing the old status in lists.
 * Returns the derived status, or null when the student has no enrollments (value left untouched).
 */
export async function syncStudentStatusShim(
  tx: TxClient,
  studentId: string,
): Promise<StudentStatus | null> {
  const rows = await tx.enrollment.findMany({
    where: { studentId },
    select: { status: true, academicYear: { select: { status: true, startDate: true } } },
  });
  const derived = deriveStudentStatus(
    rows.map((r) => ({
      status: r.status,
      academicYearStatus: r.academicYear.status,
      academicYearStart: r.academicYear.startDate,
    })),
  );
  if (derived !== null) {
    await tx.student.update({ where: { id: studentId }, data: { status: derived } });
  }
  return derived;
}
