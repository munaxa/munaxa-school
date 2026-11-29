import { Controller, Get, Injectable } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Permission } from '@school/domain';
import { RequirePermissions } from '../auth/decorators/require-permissions.decorator';
import { TenantRepository } from '../common/tenant.repository';

/** How far a new school has got with its first-time setup (walkthrough H-5). Counts only. */
export interface SetupStatus {
  schools: number;
  campuses: number;
  academicYears: number;
  activeYear: boolean;
  semesters: number;
  grades: number;
  classrooms: number;
  sections: number;
  subjects: number;
  fees: number;
  teachers: number;
  students: number;
}

@Injectable()
export class SetupStatusRepository extends TenantRepository {
  status(): Promise<SetupStatus> {
    return this.run(async (tx) => {
      const [
        schools,
        campuses,
        academicYears,
        active,
        semesters,
        grades,
        classrooms,
        sections,
        subjects,
        schedules,
        items,
        teachers,
        students,
      ] = await Promise.all([
        tx.school.count({ where: { deletedAt: null } }),
        tx.campus.count({ where: { deletedAt: null } }),
        tx.academicYear.count(),
        tx.academicYear.count({ where: { status: 'ACTIVE' } }),
        tx.semester.count(),
        tx.grade.count(),
        tx.classroom.count(),
        tx.section.count(),
        tx.subject.count({ where: { deletedAt: null } }),
        tx.gradeFeeSchedule.count({ where: { isActive: true } }),
        tx.gradeFeeItem.count({ where: { isActive: true } }),
        tx.teacher.count({ where: { deletedAt: null } }),
        tx.student.count({ where: { deletedAt: null } }),
      ]);
      return {
        schools,
        campuses,
        academicYears,
        activeYear: active > 0,
        semesters,
        grades,
        classrooms,
        sections,
        subjects,
        fees: schedules + items,
        teachers,
        students,
      };
    });
  }
}

/**
 * `GET /api/v1/setup/status`: the dashboard's first-time setup checklist, in the order the steps
 * depend on each other (school and campus, year and semesters, grades and classes, subjects, fees,
 * staff, students). For whoever sets the school up.
 */
@ApiTags('setup')
@ApiBearerAuth()
@Controller({ path: 'setup', version: '1' })
export class SetupStatusController {
  constructor(private readonly repo: SetupStatusRepository) {}

  @Get('status')
  @RequirePermissions(Permission.ACADEMICYEAR_MANAGE)
  @ApiOperation({ summary: 'First-time setup progress (counts only)' })
  status(): Promise<SetupStatus> {
    return this.repo.status();
  }
}
