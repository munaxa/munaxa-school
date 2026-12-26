import { Injectable } from '@nestjs/common';
import type { GradeRecord, Homework } from '@prisma/client';
import { TenantRepository } from '../../common/tenant.repository';
import { TenantContextStore } from '../../prisma/tenant-context';

@Injectable()
export class MeRepository extends TenantRepository {
  homeworkForSection(sectionId: string): Promise<Homework[]> {
    return this.run((tx) =>
      tx.homework.findMany({
        where: { sectionId, deletedAt: null },
        orderBy: { dueDate: 'asc' },
        take: 200,
      }),
    );
  }

  upcomingHomeworkCount(sectionId: string, from: Date): Promise<number> {
    return this.run((tx) =>
      tx.homework.count({ where: { sectionId, deletedAt: null, dueDate: { gte: from } } }),
    );
  }

  recentGrades(studentId: string): Promise<GradeRecord[]> {
    return this.run((tx) =>
      tx.gradeRecord.findMany({ where: { studentId }, orderBy: { createdAt: 'desc' }, take: 5 }),
    );
  }

  unreadNotificationCount(): Promise<number> {
    const userId = TenantContextStore.get()?.actorUserId;
    if (!userId) return Promise.resolve(0);
    return this.run((tx) => tx.notification.count({ where: { userId, readAt: null } }));
  }
}
