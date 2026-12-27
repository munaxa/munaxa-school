import { AcademicYearStatus, EnrollmentStatus, StudentStatus } from '@prisma/client';
import type { TxClient } from '../../prisma/tenant.helpers';
import { syncStudentStatusShim } from './student-status-shim';

const year = { status: AcademicYearStatus.ACTIVE, startDate: new Date('2026-09-01') };

const fakeTx = (statuses: EnrollmentStatus[]) => {
  const update = jest.fn().mockResolvedValue({});
  const tx = {
    enrollment: {
      findMany: jest
        .fn()
        .mockResolvedValue(statuses.map((status) => ({ status, academicYear: year }))),
    },
    student: { update },
  } as unknown as TxClient;
  return { tx, update };
};

describe('syncStudentStatusShim', () => {
  it('marks a student whose only admission was cancelled as no longer active', async () => {
    const { tx, update } = fakeTx([EnrollmentStatus.CANCELLED]);
    await expect(syncStudentStatusShim(tx, 's1')).resolves.toBe(StudentStatus.INACTIVE);
    expect(update).toHaveBeenCalledWith({
      where: { id: 's1' },
      data: { status: StudentStatus.INACTIVE },
    });
  });

  it('keeps an enrolled student active', async () => {
    const { tx } = fakeTx([EnrollmentStatus.ACTIVE]);
    await expect(syncStudentStatusShim(tx, 's1')).resolves.toBe(StudentStatus.ACTIVE);
  });

  it('leaves a student with no enrollments untouched', async () => {
    const { tx, update } = fakeTx([]);
    await expect(syncStudentStatusShim(tx, 's1')).resolves.toBeNull();
    expect(update).not.toHaveBeenCalled();
  });
});
