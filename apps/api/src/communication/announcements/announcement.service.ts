import { BadRequestException, Injectable } from '@nestjs/common';
import type { Announcement } from '@prisma/client';
import { AnnouncementRepository } from './announcement.repository';
import { NotificationEventBus } from '../engine/notification-event-bus';
import { NotificationEventType } from '../engine/notification-events';
import type { CreateAnnouncementDto } from './announcement.dto';
import { TeacherScopeService } from '../../teacher-portal/scope/teacher-scope.service';
import { TenantContextStore } from '../../prisma/tenant-context';

@Injectable()
export class AnnouncementService {
  constructor(
    private readonly repo: AnnouncementRepository,
    private readonly bus: NotificationEventBus,
    private readonly teacherScope: TeacherScopeService,
  ) {}

  async create(dto: CreateAnnouncementDto): Promise<Announcement & { recipients: number }> {
    if (
      dto.audience === 'SECTION' &&
      dto.sectionId &&
      !(await this.repo.sectionExists(dto.sectionId))
    ) {
      throw new BadRequestException('Section not found in this tenant');
    }
    const announcement = await this.repo.create({
      title: dto.title,
      body: dto.body,
      audience: dto.audience,
      sectionId: dto.sectionId ?? null,
    });

    // Modules never send directly — raise an event; the engine handles preference/priority/channels.
    const { recipients } = await this.bus.emit({
      type: NotificationEventType.AnnouncementCreated,
      recipients: { audience: dto.audience, sectionId: dto.sectionId ?? null },
      title: dto.title,
      body: dto.body,
      context: { Body: dto.body },
      announcementId: announcement.id,
    });

    return { ...announcement, recipients };
  }

  /**
   * Announcements the caller is an audience of (H-3). School staff see every announcement.
   * Teachers, parents and students see school-wide ones, the ones for their group, the class
   * messages of their own classes (or their children's), and anything they published.
   */
  async list(): Promise<Announcement[]> {
    const scope = await this.teacherScope.scope();
    if (!scope) return this.repo.findMany();
    const audiences: Array<'ALL' | 'PARENTS' | 'TEACHERS' | 'STUDENTS'> = ['ALL'];
    if (scope.teacher) audiences.push('TEACHERS');
    if (scope.parent) audiences.push('PARENTS');
    if (scope.student) audiences.push('STUDENTS');
    const sections = [...new Set([...scope.teachSections, ...scope.familySections])];
    const userId = TenantContextStore.get()?.actorUserId;
    return this.repo.findMany({
      OR: [
        { audience: { in: audiences } },
        { audience: 'SECTION', sectionId: { in: sections } },
        ...(userId ? [{ publishedById: userId }] : []),
      ],
    });
  }
}
