import { Injectable } from '@nestjs/common';
import type { ClassDay, ClassDayEntry, ExamSchedule, ExamScheduleEntry } from '@prisma/client';
import { TenantRepository } from '../../common/tenant.repository';

export type ClassDayWithEntries = ClassDay & {
  entries: ClassDayEntry[];
  section: { id: string; name: string; grade: { id: string; nameEn: string; nameAr: string } };
};
export type ExamScheduleWithEntries = ExamSchedule & {
  entries: ExamScheduleEntry[];
  grade: { id: string; nameEn: string; nameAr: string };
};

const classDayInclude = {
  entries: { orderBy: { createdAt: 'asc' as const } },
  section: {
    select: { id: true, name: true, grade: { select: { id: true, nameEn: true, nameAr: true } } },
  },
};
const examInclude = {
  entries: { orderBy: [{ date: 'asc' as const }, { createdAt: 'asc' as const }] },
  grade: { select: { id: true, nameEn: true, nameAr: true } },
};

/** Data access for daily class summaries and exam schedules (tenant-scoped by RLS). */
@Injectable()
export class ClassNewsRepository extends TenantRepository {
  /** The classes among `ids` that exist in this school, with their grade. */
  sections(ids: string[]): Promise<{ id: string; name: string; gradeId: string }[]> {
    return this.run((tx) =>
      tx.section.findMany({
        where: { id: { in: ids } },
        select: { id: true, name: true, gradeId: true },
      }),
    );
  }

  sectionIdsOfGrade(gradeId: string): Promise<string[]> {
    return this.run(async (tx) =>
      (await tx.section.findMany({ where: { gradeId }, select: { id: true } })).map((s) => s.id),
    );
  }

  gradeExists(gradeId: string): Promise<boolean> {
    return this.run(async (tx) => (await tx.grade.count({ where: { id: gradeId } })) > 0);
  }

  // ----- Daily summaries -------------------------------------------------------

  classDaysOn(date: Date, gradeId?: string): Promise<ClassDayWithEntries[]> {
    return this.run((tx) =>
      tx.classDay.findMany({
        where: { date, ...(gradeId ? { section: { gradeId } } : {}) },
        include: classDayInclude,
        orderBy: [{ section: { grade: { level: 'asc' } } }, { section: { name: 'asc' } }],
      }),
    );
  }

  findClassDay(id: string): Promise<ClassDayWithEntries | null> {
    return this.run((tx) => tx.classDay.findFirst({ where: { id }, include: classDayInclude }));
  }

  /**
   * Write the day's summary for one class: the note, and the subjects as given (subjects left out
   * are removed). Returns the row and whether this call is the one that marks it sent, so only one
   * alert ever goes out for a class and day.
   */
  saveClassDay(input: {
    sectionId: string;
    date: Date;
    noteToParents: string | null;
    entries: { subject: string; text: string }[];
    userId: string;
    send: boolean;
  }): Promise<{ day: ClassDayWithEntries; justSent: boolean }> {
    return this.run(async (tx, tenantId) => {
      const day = await tx.classDay.upsert({
        where: { sectionId_date: { sectionId: input.sectionId, date: input.date } },
        create: {
          tenantId,
          sectionId: input.sectionId,
          date: input.date,
          noteToParents: input.noteToParents,
        },
        update: { noteToParents: input.noteToParents },
      });
      const subjects = input.entries.map((e) => e.subject);
      await tx.classDayEntry.deleteMany({
        where: { classDayId: day.id, subject: { notIn: subjects } },
      });
      for (const e of input.entries) {
        await tx.classDayEntry.upsert({
          where: { classDayId_subject: { classDayId: day.id, subject: e.subject } },
          create: {
            tenantId,
            classDayId: day.id,
            subject: e.subject,
            text: e.text,
            writtenById: input.userId,
          },
          update: { text: e.text, writtenById: input.userId },
        });
      }
      let justSent = false;
      if (input.send) {
        // Claim the send: only the call that flips sentAt from null alerts anyone.
        const claimed = await tx.classDay.updateMany({
          where: { id: day.id, sentAt: null },
          data: { sentAt: new Date(), sentById: input.userId },
        });
        justSent = claimed.count === 1;
      }
      const saved = await tx.classDay.findFirstOrThrow({
        where: { id: day.id },
        include: classDayInclude,
      });
      return { day: saved, justSent };
    });
  }

  deleteClassDay(id: string): Promise<void> {
    return this.run(async (tx) => {
      await tx.classDay.delete({ where: { id } });
      // Its alert leaves every family's inbox too.
      await tx.notification.updateMany({
        where: { archivedAt: null, data: { path: ['classDayId'], equals: id } },
        data: { archivedAt: new Date(), status: 'ARCHIVED' },
      });
    });
  }

  /** Sent summaries of one class, newest first. */
  sentClassDays(sectionId: string, since: Date): Promise<ClassDayWithEntries[]> {
    return this.run((tx) =>
      tx.classDay.findMany({
        where: { sectionId, sentAt: { not: null }, date: { gte: since } },
        include: classDayInclude,
        orderBy: { date: 'desc' },
        take: 60,
      }),
    );
  }

  // ----- Exam schedules --------------------------------------------------------

  examSchedules(gradeId?: string): Promise<ExamScheduleWithEntries[]> {
    return this.run((tx) =>
      tx.examSchedule.findMany({
        where: { deletedAt: null, ...(gradeId ? { gradeId } : {}) },
        include: examInclude,
        orderBy: { createdAt: 'desc' },
        take: 100,
      }),
    );
  }

  findExamSchedule(id: string): Promise<ExamScheduleWithEntries | null> {
    return this.run((tx) =>
      tx.examSchedule.findFirst({ where: { id, deletedAt: null }, include: examInclude }),
    );
  }

  createExamSchedule(input: {
    gradeId: string;
    title: string;
    entries: { date: Date; subject: string; material: string }[];
    userId: string;
  }): Promise<ExamScheduleWithEntries> {
    return this.run(async (tx, tenantId) => {
      const s = await tx.examSchedule.create({
        data: {
          tenantId,
          gradeId: input.gradeId,
          title: input.title,
          createdById: input.userId,
          entries: { create: input.entries.map((e) => ({ ...e, tenantId })) },
        },
      });
      return tx.examSchedule.findFirstOrThrow({ where: { id: s.id }, include: examInclude });
    });
  }

  replaceExamSchedule(
    id: string,
    input: {
      gradeId: string;
      title: string;
      entries: { date: Date; subject: string; material: string }[];
    },
  ): Promise<ExamScheduleWithEntries> {
    return this.run(async (tx, tenantId) => {
      await tx.examScheduleEntry.deleteMany({ where: { examScheduleId: id } });
      await tx.examSchedule.update({
        where: { id },
        data: {
          gradeId: input.gradeId,
          title: input.title,
          entries: { create: input.entries.map((e) => ({ ...e, tenantId })) },
        },
      });
      return tx.examSchedule.findFirstOrThrow({ where: { id }, include: examInclude });
    });
  }

  /** Mark published; true only for the call that published it (one alert per schedule). */
  publishExamSchedule(id: string): Promise<boolean> {
    return this.run(async (tx) => {
      const r = await tx.examSchedule.updateMany({
        where: { id, deletedAt: null, publishedAt: null },
        data: { publishedAt: new Date() },
      });
      return r.count === 1;
    });
  }

  deleteExamSchedule(id: string): Promise<void> {
    return this.run(async (tx) => {
      await tx.examSchedule.update({ where: { id }, data: { deletedAt: new Date() } });
      // Its alerts leave every family's inbox too.
      await tx.notification.updateMany({
        where: { archivedAt: null, data: { path: ['examScheduleId'], equals: id } },
        data: { archivedAt: new Date(), status: 'ARCHIVED' },
      });
    });
  }

  /** Published schedules of a grade that still have an exam on or after `from`. */
  publishedExamSchedules(gradeId: string, from: Date): Promise<ExamScheduleWithEntries[]> {
    return this.run((tx) =>
      tx.examSchedule.findMany({
        where: {
          gradeId,
          deletedAt: null,
          publishedAt: { not: null },
          entries: { some: { date: { gte: from } } },
        },
        include: examInclude,
        orderBy: { publishedAt: 'desc' },
        take: 10,
      }),
    );
  }

  schoolTimezone(sectionId: string): Promise<string> {
    return this.run(async (tx) => {
      const section = await tx.section.findFirst({
        where: { id: sectionId },
        select: {
          grade: { select: { campus: { select: { school: { select: { timezone: true } } } } } },
        },
      });
      return section?.grade.campus.school.timezone ?? 'Asia/Amman';
    });
  }
}
