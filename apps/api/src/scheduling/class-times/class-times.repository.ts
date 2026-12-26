import { Injectable } from '@nestjs/common';
import type { ClassTimes, Prisma } from '@prisma/client';
import { TenantRepository } from '../../common/tenant.repository';

export type ClassTimesWithGrades = ClassTimes & { grades: { id: string }[] };

export interface ClassTimesData {
  name: string;
  firstClassStart: string;
  classCount: number;
  classMinutes: number;
  minutesBetweenClasses: number;
  breaks: Prisma.InputJsonValue;
}

/** The class times of a campus and which grades follow each one. RLS scopes every query. */
@Injectable()
export class ClassTimesRepository extends TenantRepository {
  campusExists(campusId: string): Promise<boolean> {
    return this.run(
      async (tx) =>
        (await tx.campus.findFirst({ where: { id: campusId, deletedAt: null } })) !== null,
    );
  }

  list(campusId: string): Promise<ClassTimesWithGrades[]> {
    return this.run((tx) =>
      tx.classTimes.findMany({
        where: { campusId },
        include: { grades: { select: { id: true } } },
        orderBy: { createdAt: 'asc' },
      }),
    );
  }

  /** The campus's grades, lowest first, with the class times each follows. */
  grades(campusId: string) {
    return this.run((tx) =>
      tx.grade.findMany({
        where: { campusId },
        select: { id: true, nameEn: true, nameAr: true, level: true, classTimesId: true },
        orderBy: { level: 'asc' },
      }),
    );
  }

  findById(id: string): Promise<ClassTimesWithGrades | null> {
    return this.run((tx) =>
      tx.classTimes.findFirst({ where: { id }, include: { grades: { select: { id: true } } } }),
    );
  }

  /** How many of `gradeIds` are grades of this campus (to refuse grades from elsewhere). */
  countCampusGrades(campusId: string, gradeIds: string[]): Promise<number> {
    return this.run((tx) => tx.grade.count({ where: { campusId, id: { in: gradeIds } } }));
  }

  /**
   * Create class times and give them their grades. A grade follows one set of class times, so a
   * grade picked here leaves whichever set it followed before.
   */
  create(
    campusId: string,
    data: ClassTimesData,
    gradeIds: string[],
  ): Promise<ClassTimesWithGrades> {
    return this.run(async (tx, tenantId) => {
      const row = await tx.classTimes.create({ data: { ...data, tenantId, campusId } });
      await tx.grade.updateMany({
        where: { campusId, id: { in: gradeIds } },
        data: { classTimesId: row.id },
      });
      return tx.classTimes.findFirstOrThrow({
        where: { id: row.id },
        include: { grades: { select: { id: true } } },
      });
    });
  }

  /** Change class times and set exactly which grades follow them. */
  update(
    id: string,
    campusId: string,
    data: ClassTimesData,
    gradeIds: string[],
  ): Promise<ClassTimesWithGrades> {
    return this.run(async (tx) => {
      await tx.classTimes.update({ where: { id }, data });
      await tx.grade.updateMany({
        where: { classTimesId: id, id: { notIn: gradeIds } },
        data: { classTimesId: null },
      });
      await tx.grade.updateMany({
        where: { campusId, id: { in: gradeIds } },
        data: { classTimesId: id },
      });
      return tx.classTimes.findFirstOrThrow({
        where: { id },
        include: { grades: { select: { id: true } } },
      });
    });
  }

  /** Delete class times; their grades go back to times typed by hand (the FK sets them null). */
  remove(id: string): Promise<void> {
    return this.run(async (tx) => {
      await tx.classTimes.delete({ where: { id } });
    });
  }

  /** The class times a classroom's grade follows, or null. */
  forSection(sectionId: string): Promise<ClassTimes | null> {
    return this.run(async (tx) => {
      const section = await tx.section.findFirst({
        where: { id: sectionId },
        select: { grade: { select: { classTimes: true } } },
      });
      return section?.grade.classTimes ?? null;
    });
  }
}
