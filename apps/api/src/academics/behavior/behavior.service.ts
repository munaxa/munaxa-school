import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { BehaviorLog } from '@prisma/client';
import { BehaviorRepository } from './behavior.repository';
import { TenantContextStore } from '../../prisma/tenant-context';
import { TeacherScopeService } from '../../teacher-portal/scope/teacher-scope.service';
import type { CreateBehaviorDto } from './behavior.dto';

@Injectable()
export class BehaviorService {
  constructor(
    private readonly repo: BehaviorRepository,
    private readonly teacherScope: TeacherScopeService,
  ) {}

  async create(dto: CreateBehaviorDto): Promise<BehaviorLog> {
    if (!(await this.repo.studentExists(dto.studentId))) {
      throw new BadRequestException('Student not found in this tenant');
    }
    // Teachers record behavior only for students in their classes (H-2).
    await this.teacherScope.assertStudents([dto.studentId], undefined, 'write');
    return this.repo.create({
      studentId: dto.studentId,
      type: dto.type,
      category: dto.category ?? null,
      title: dto.title,
      description: dto.description ?? null,
      points: dto.points ?? 0,
      date: new Date(dto.date),
      recordedById: TenantContextStore.get()?.actorUserId ?? null,
    });
  }

  async listForStudent(studentId: string): Promise<BehaviorLog[]> {
    // Teachers: students in their classes; parents: their children; students: themselves.
    await this.teacherScope.assertStudents([studentId]);
    return this.repo.findByStudent(studentId);
  }

  async remove(id: string): Promise<void> {
    const log = await this.repo.findById(id);
    if (!log) throw new NotFoundException('Behavior log not found');
    await this.teacherScope.assertStudents([log.studentId], undefined, 'write');
    await this.teacherScope.assertOwnRecord(
      log.recordedById,
      'Only the teacher who recorded this note can delete it',
    );
    await this.repo.delete(id);
  }
}
