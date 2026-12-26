import { Injectable } from '@nestjs/common';
import type { GradeRecord, Homework } from '@prisma/client';
import { StudentScopeService } from '../common/student-scope.service';
import { ResourceService, type ResourceView } from '../resources/resource.service';
import { ClassNewsReader } from '../../academics/class-news/class-news.service';
import {
  GamificationService,
  type GamificationSummary,
} from '../gamification/gamification.service';
import { SchedulingService } from '../../scheduling/scheduling.service';
import { MeRepository } from './me.repository';

export interface StudentDashboard {
  student: {
    id: string;
    firstNameEn: string;
    lastNameEn: string;
    firstNameAr: string;
    lastNameAr: string;
    sectionId: string | null;
    status: string;
  };
  upcomingHomework: number;
  recentGrades: GradeRecord[];
  gamification: {
    totalPoints: number;
    level: number;
    achievementCount: number;
  };
  unreadNotifications: number;
}

@Injectable()
export class MeService {
  constructor(
    private readonly repo: MeRepository,
    private readonly scope: StudentScopeService,
    private readonly resources: ResourceService,
    private readonly gamification: GamificationService,
    private readonly scheduling: SchedulingService,
    private readonly classNews: ClassNewsReader,
  ) {}

  async dashboard(): Promise<StudentDashboard> {
    const student = await this.scope.requireStudent();
    const now = new Date();

    // No attendance here: a student does not see their own attendance, their parents do
    // (owner, 26 Dec 2026).
    const [upcomingHomework, recentGrades, gami, unread] = await Promise.all([
      student.sectionId
        ? this.repo.upcomingHomeworkCount(student.sectionId, now)
        : Promise.resolve(0),
      this.repo.recentGrades(student.id),
      this.gamification.summary(student.id),
      this.repo.unreadNotificationCount(),
    ]);

    return {
      student: {
        id: student.id,
        firstNameEn: student.firstNameEn,
        lastNameEn: student.lastNameEn,
        firstNameAr: student.firstNameAr,
        lastNameAr: student.lastNameAr,
        sectionId: student.sectionId,
        status: student.status,
      },
      upcomingHomework,
      recentGrades,
      gamification: {
        totalPoints: gami.totalPoints,
        level: gami.level,
        achievementCount: gami.achievements.length,
      },
      unreadNotifications: unread,
    };
  }

  async homework(): Promise<Homework[]> {
    const student = await this.scope.requireStudent();
    if (!student.sectionId) return [];
    return this.repo.homeworkForSection(student.sectionId);
  }

  // The student's weekly timetable is inherited from their section's PUBLISHED SchedulePlan, resolved
  // by the platform SchedulingService (no per-student timetable records exist).
  async timetable() {
    const student = await this.scope.requireStudent();
    return this.scheduling.getStudentSchedule(student.sectionId);
  }

  /** Live "now attending / next class" for the student app dashboard. */
  async liveClass() {
    const student = await this.scope.requireStudent();
    return this.scheduling.getStudentCurrentClass(student.sectionId);
  }

  /** What the student's class studied each day (sent summaries, newest first). */
  async classDays() {
    const student = await this.scope.requireStudent();
    return this.classNews.classDays(student.sectionId);
  }

  /** The published exam schedules of the student's grade with an exam still to come. */
  async exams() {
    const student = await this.scope.requireStudent();
    return this.classNews.exams(student.sectionId);
  }

  async resourceLibrary(): Promise<ResourceView[]> {
    const student = await this.scope.requireStudent();
    return this.resources.listForStudent(student.sectionId);
  }

  /**
   * Points, level and badges. No streaks or present days: those come from attendance, which a
   * student does not see (owner, 26 Dec 2026).
   */
  async gamificationSummary(): Promise<
    Omit<GamificationSummary, 'currentStreak' | 'longestStreak' | 'totalPresentDays'>
  > {
    const studentId = await this.scope.requireStudentId();
    const { currentStreak, longestStreak, totalPresentDays, ...summary } =
      await this.gamification.summary(studentId);
    void currentStreak;
    void longestStreak;
    void totalPresentDays;
    return summary;
  }

  async achievements() {
    const studentId = await this.scope.requireStudentId();
    return this.gamification.earnedFor(studentId);
  }
}
