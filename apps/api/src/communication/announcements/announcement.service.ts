import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Announcement, Prisma } from '@prisma/client';
import { Permission } from '@school/domain';
import { AnnouncementRepository, type AnnouncementWrite } from './announcement.repository';
import { NotificationEventBus } from '../engine/notification-event-bus';
import { NotificationEventType } from '../engine/notification-events';
import type { CreateAnnouncementDto } from './announcement.dto';
import { TeacherScopeService } from '../../teacher-portal/scope/teacher-scope.service';
import { TenantContextStore } from '../../prisma/tenant-context';

/** How far ahead an announcement can be planned. */
const MAX_AHEAD_MS = 366 * 24 * 60 * 60 * 1000;
/** The push shows the title and this much of the message (the app shows all of it). */
const PUSH_BODY_CHARS = 160;

@Injectable()
export class AnnouncementService {
  constructor(
    private readonly repo: AnnouncementRepository,
    private readonly bus: NotificationEventBus,
    private readonly teacherScope: TeacherScopeService,
  ) {}

  /** Save a new announcement and send it now, plan it, or keep it as a draft. */
  async create(dto: CreateAnnouncementDto): Promise<Announcement & { recipients: number }> {
    const data = await this.prepare(dto);
    const announcement = await this.repo.create(data);
    const recipients = announcement.status === 'SENT' ? await this.fanOut(announcement) : 0;
    return { ...announcement, recipients };
  }

  /** Change a draft or a scheduled announcement (and send it now, re-plan it, or keep it). */
  async update(
    id: string,
    dto: CreateAnnouncementDto,
  ): Promise<Announcement & { recipients: number }> {
    await this.requireUnsent(id);
    const data = await this.prepare(dto);
    const updated = await this.repo.updateUnsent(id, data);
    if (!updated) throw this.alreadySent();
    const recipients = updated.status === 'SENT' ? await this.fanOut(updated) : 0;
    return { ...updated, recipients };
  }

  /** Send a draft or a scheduled announcement at once. */
  async sendNow(id: string): Promise<Announcement & { recipients: number }> {
    await this.requireUnsent(id);
    const sent = await this.repo.updateUnsent(id, { status: 'SENT', sentAt: new Date() });
    if (!sent) throw this.alreadySent();
    return { ...sent, recipients: await this.fanOut(sent) };
  }

  /** Delete a draft or a scheduled announcement. */
  async remove(id: string): Promise<void> {
    await this.requireUnsent(id);
    if (!(await this.repo.deleteUnsent(id))) throw this.alreadySent();
  }

  /** Take a sent announcement back: it leaves every reader's messages. */
  async withdraw(id: string): Promise<{ withdrawn: true }> {
    const found = await this.repo.findById(id);
    if (!found) throw new NotFoundException('Announcement not found');
    if (!(await this.repo.withdraw(id))) {
      throw new ConflictException('Only a sent announcement can be withdrawn.');
    }
    return { withdrawn: true };
  }

  /**
   * Announcements the caller is an audience of (H-3). The office (who can manage them) sees every
   * one, drafts and planned ones included. Everybody else only ever sees sent ones: teachers,
   * parents and students the school-wide ones, the ones for their group, the class messages of
   * their own classes (or their children's), and anything they published.
   */
  async list(): Promise<Announcement[]> {
    const context = TenantContextStore.get();
    if (context?.permissions?.includes(Permission.ANNOUNCEMENT_MANAGE)) return this.repo.findMany();
    const scope = await this.teacherScope.scope();
    if (!scope) return this.repo.findMany({ status: 'SENT' });
    const audiences: Array<'ALL' | 'PARENTS' | 'TEACHERS' | 'STUDENTS'> = ['ALL'];
    if (scope.teacher) audiences.push('TEACHERS');
    if (scope.parent) audiences.push('PARENTS');
    if (scope.student) audiences.push('STUDENTS');
    const sections = [...new Set([...scope.teachSections, ...scope.familySections])];
    const userId = context?.actorUserId;
    return this.repo.findMany({
      status: 'SENT',
      OR: [
        { audience: { in: audiences } },
        { audience: 'SECTION', sectionId: { in: sections } },
        ...(userId ? [{ publishedById: userId }] : []),
      ],
    });
  }

  /**
   * Tell the audience: one notification each (in both languages, so the app shows the reader's)
   * and a push in the language each phone is set to. Used when an announcement is sent now and by
   * the once-a-minute check for planned ones (inside that school's context).
   */
  async fanOut(a: Announcement): Promise<number> {
    // Modules never send directly — raise an event; the engine handles preference/priority/channels.
    const { recipients } = await this.bus.emit({
      type: NotificationEventType.AnnouncementCreated,
      recipients: { audience: a.audience, sectionId: a.sectionId },
      title: a.title,
      body: a.body,
      context: { Body: a.body },
      content: {
        titleEn: a.titleEn ?? a.title,
        bodyEn: a.bodyEn ?? a.body,
        titleAr: a.titleAr ?? a.titleEn ?? a.title,
        bodyAr: a.bodyAr ?? a.bodyEn ?? a.body,
      },
      pushBodyChars: PUSH_BODY_CHARS,
      announcementId: a.id,
      data: { route: '/messages', announcementId: a.id },
    });
    // Withdrawn while it was being sent: the rows written after the withdraw go too (their pushes
    // are dropped by the queue, which skips archived notifications).
    if ((await this.repo.findById(a.id))?.status === 'WITHDRAWN') {
      await this.repo.archiveNotifications(a.id);
    }
    return recipients;
  }

  // ----- helpers ---------------------------------------------------------------

  private async prepare(dto: CreateAnnouncementDto): Promise<AnnouncementWrite> {
    if (dto.audience === 'SECTION') {
      if (!dto.sectionId) throw new BadRequestException('Choose the class.');
      if (!(await this.repo.sectionExists(dto.sectionId))) {
        throw new BadRequestException('Section not found in this tenant');
      }
    }
    const text = announcementText(dto);
    const send = dto.send ?? 'NOW';
    const base = {
      ...text,
      audience: dto.audience,
      sectionId: dto.audience === 'SECTION' ? (dto.sectionId ?? null) : null,
    };
    if (send === 'DRAFT') return { ...base, status: 'DRAFT', publishAt: null, sentAt: null };
    if (send === 'LATER') {
      return { ...base, status: 'SCHEDULED', publishAt: planned(dto.publishAt), sentAt: null };
    }
    return { ...base, status: 'SENT', publishAt: null, sentAt: new Date() };
  }

  private async requireUnsent(id: string): Promise<Announcement> {
    const found = await this.repo.findById(id);
    if (!found) throw new NotFoundException('Announcement not found');
    if (found.status !== 'DRAFT' && found.status !== 'SCHEDULED') throw this.alreadySent();
    return found;
  }

  private alreadySent(): ConflictException {
    return new ConflictException(
      'This announcement was already sent, so it can no longer be changed. Withdraw it instead.',
    );
  }
}

/** The title and message in each language written, and the one shown when a language is missing. */
export function announcementText(
  dto: Pick<CreateAnnouncementDto, 'titleEn' | 'titleAr' | 'bodyEn' | 'bodyAr' | 'title' | 'body'>,
): Pick<
  Prisma.AnnouncementUncheckedCreateInput,
  'title' | 'body' | 'titleEn' | 'titleAr' | 'bodyEn' | 'bodyAr'
> {
  const titleEn = clean(dto.titleEn ?? dto.title);
  const bodyEn = clean(dto.bodyEn ?? dto.body);
  const titleAr = clean(dto.titleAr);
  const bodyAr = clean(dto.bodyAr);
  if ((titleEn === null) !== (bodyEn === null)) {
    throw new BadRequestException('Write both the English title and the English message.');
  }
  if ((titleAr === null) !== (bodyAr === null)) {
    throw new BadRequestException('Write both the Arabic title and the Arabic message.');
  }
  if (titleEn === null && titleAr === null) {
    throw new BadRequestException('Write the announcement in English, Arabic or both.');
  }
  return {
    title: (titleEn ?? titleAr) as string,
    body: (bodyEn ?? bodyAr) as string,
    titleEn,
    titleAr,
    bodyEn,
    bodyAr,
  };
}

function clean(value: string | undefined | null): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

function planned(publishAt: string | undefined): Date {
  const at = publishAt ? new Date(publishAt) : null;
  if (!at || Number.isNaN(at.getTime())) throw new BadRequestException('Choose when to send it.');
  if (at.getTime() <= Date.now()) {
    throw new BadRequestException('Choose a time in the future, or send it now.');
  }
  if (at.getTime() - Date.now() > MAX_AHEAD_MS) {
    throw new BadRequestException('An announcement can be planned up to a year ahead.');
  }
  return at;
}
