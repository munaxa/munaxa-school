import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import type { TeacherAttendance } from '@prisma/client';
import { TeacherAttendanceRepository } from './teacher-attendance.repository';
import { TenantContextStore } from '../../prisma/tenant-context';
import { TeacherScopeService } from '../../teacher-portal/scope/teacher-scope.service';
import type { MarkTeacherAttendanceDto } from './teacher-attendance.dto';

@Injectable()
export class TeacherAttendanceService {
  constructor(
    private readonly repo: TeacherAttendanceRepository,
    private readonly teacherScope: TeacherScopeService,
  ) {}

  async mark(dto: MarkTeacherAttendanceDto): Promise<TeacherAttendance> {
    if (!(await this.repo.teacherExists(dto.teacherId))) {
      throw new BadRequestException('Teacher not found in this tenant');
    }
    // A teacher may record only their own attendance; school-wide staff record anyone's (M-5).
    const scope = await this.teacherScope.scope();
    if (scope) {
      const me = await this.teacherScope.currentTeacher();
      if (!scope.teacher || !me || me.id !== dto.teacherId) {
        throw new ForbiddenException('You can record only your own attendance');
      }
    }
    const d = new Date(dto.date);
    return this.repo.upsert({
      teacherId: dto.teacherId,
      date: new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())),
      status: dto.status,
      checkInAt: dto.checkInAt ? new Date(dto.checkInAt) : null,
      note: dto.note ?? null,
      markedById: TenantContextStore.get()?.actorUserId ?? null,
    });
  }

  async listForDate(date: string): Promise<TeacherAttendance[]> {
    const d = new Date(date);
    const rows = await this.repo.findForDate(
      new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())),
    );
    // Restricted callers (teachers, parents, students) see at most their own row.
    const scope = await this.teacherScope.scope();
    if (!scope) return rows;
    const me = scope.teacher ? await this.teacherScope.currentTeacher() : null;
    return me ? rows.filter((r) => r.teacherId === me.id) : [];
  }
}
