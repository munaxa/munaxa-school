import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { AnnouncementAudience } from '@prisma/client';
import {
  IsDateString,
  IsEnum,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  ValidateIf,
} from 'class-validator';

/** What to do with the announcement once saved. */
export const ANNOUNCEMENT_SEND = ['NOW', 'LATER', 'DRAFT'] as const;
export type AnnouncementSend = (typeof ANNOUNCEMENT_SEND)[number];

/**
 * A new announcement, or the new text of a draft / scheduled one. The title and message can be
 * written in English, Arabic or both (each language given needs both its title and its message);
 * a reader whose language is missing sees the other one. `title`/`body` are the older one-language
 * fields and count as English.
 */
export class CreateAnnouncementDto {
  @ApiPropertyOptional({ example: 'Parent-Teacher Meeting' })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  titleEn?: string;

  @ApiPropertyOptional({ example: 'اجتماع أولياء الأمور' })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  titleAr?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(4000)
  bodyEn?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(4000)
  bodyAr?: string;

  @ApiPropertyOptional({ description: 'Older field: the English title' })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  title?: string;

  @ApiPropertyOptional({ description: 'Older field: the English message' })
  @IsOptional()
  @IsString()
  @MaxLength(4000)
  body?: string;

  @ApiProperty({ enum: AnnouncementAudience, default: AnnouncementAudience.ALL })
  @IsEnum(AnnouncementAudience)
  audience!: AnnouncementAudience;

  @ApiPropertyOptional({ format: 'uuid', description: 'Required when audience = SECTION' })
  @ValidateIf((o: CreateAnnouncementDto) => o.audience === AnnouncementAudience.SECTION)
  @IsUUID()
  sectionId?: string;

  @ApiPropertyOptional({
    enum: ANNOUNCEMENT_SEND,
    default: 'NOW',
    description: 'NOW sends it at once, LATER at publishAt, DRAFT keeps it unsent',
  })
  @IsOptional()
  @IsIn(ANNOUNCEMENT_SEND)
  send?: AnnouncementSend;

  @ApiPropertyOptional({ description: 'When to send it (ISO time); required when send = LATER' })
  @ValidateIf((o: CreateAnnouncementDto) => o.send === 'LATER')
  @IsDateString()
  publishAt?: string;
}
