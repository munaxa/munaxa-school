import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsDateString,
  IsIn,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import type { ExamKind } from '@prisma/client';
import { EXAM_KINDS } from '../academics/exams/exam-kinds';

export class TeacherHomeworkDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  sectionId!: string;

  @ApiProperty({ example: 'Mathematics' })
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  subject!: string;

  @ApiProperty({ example: 'Chapter 3 exercises' })
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  title!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string;

  @ApiProperty({ example: '2026-12-03' })
  @IsDateString()
  dueDate!: string;
}

export class UpdateTeacherHomeworkDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  title?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string;

  @ApiPropertyOptional({ example: '2026-12-03' })
  @IsOptional()
  @IsDateString()
  dueDate?: string;
}

export class GradeEntryDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  studentId!: string;

  @ApiProperty({ example: 17.5 })
  @IsNumber()
  @Min(0)
  @Max(100000)
  score!: number;
}

export class SaveClassGradesDto {
  @ApiProperty({ example: 'Mathematics' })
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  subject!: string;

  @ApiPropertyOptional({
    example: 'Quiz 1',
    description: "The mark's name, for a grade with no exams set up",
  })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  assessment?: string;

  @ApiPropertyOptional({
    enum: EXAM_KINDS,
    description: "One of the grade's exams (Settings > Exams); required once the grade is set up",
  })
  @IsOptional()
  @IsIn([...EXAM_KINDS])
  examKind?: ExamKind;

  @ApiPropertyOptional({
    example: 20,
    description: 'For a grade with no exams set up; otherwise the exam sets it',
  })
  @IsOptional()
  @IsNumber()
  @Min(1)
  @Max(100000)
  maxScore?: number;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  semesterId?: string;

  @ApiPropertyOptional({ example: 0.1 })
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(1)
  weight?: number;

  @ApiProperty({ type: [GradeEntryDto] })
  @ValidateNested({ each: true })
  @Type(() => GradeEntryDto)
  @ArrayMinSize(1)
  @ArrayMaxSize(200)
  entries!: GradeEntryDto[];
}

export class ClassMessageDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  sectionId!: string;

  @ApiProperty({ example: 'Science trip on Thursday' })
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  title!: string;

  @ApiProperty()
  @IsString()
  @MinLength(1)
  @MaxLength(4000)
  body!: string;
}

export const HAND_IN_STATUSES = ['HANDED_IN', 'LATE', 'MISSING', 'EXCUSED'] as const;
export type HandInStatus = (typeof HAND_IN_STATUSES)[number];

export class HandInEntryDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  studentId!: string;

  @ApiProperty({ enum: HAND_IN_STATUSES, example: 'MISSING' })
  @IsIn(HAND_IN_STATUSES)
  status!: HandInStatus;
}

export class SaveHandInsDto {
  @ApiProperty({ type: [HandInEntryDto] })
  @ValidateNested({ each: true })
  @Type(() => HandInEntryDto)
  @ArrayMinSize(1)
  @ArrayMaxSize(200)
  entries!: HandInEntryDto[];
}
