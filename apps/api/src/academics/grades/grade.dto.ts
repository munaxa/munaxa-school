import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import type { ExamKind } from '@prisma/client';
import {
  IsIn,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { EXAM_KINDS } from '../exams/exam-kinds';

export class CreateGradeDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  studentId!: string;

  @ApiProperty({ example: 'Mathematics' })
  @IsString()
  @MaxLength(120)
  subject!: string;

  @ApiPropertyOptional({
    example: 'Midterm',
    description: "The mark's name, for a grade with no exams set up",
  })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  assessment?: string;

  @ApiPropertyOptional({
    enum: EXAM_KINDS,
    description: "One of the grade's exams (Settings > Exams); required once the grade is set up",
  })
  @IsOptional()
  @IsIn([...EXAM_KINDS])
  examKind?: ExamKind;

  @ApiProperty({ example: 85 })
  @IsNumber()
  @Min(0)
  @Max(100000)
  score!: number;

  @ApiPropertyOptional({
    example: 100,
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
  sectionId?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  semesterId?: string;

  @ApiPropertyOptional({ example: 0.4, description: 'Weight toward the final grade' })
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(1)
  weight?: number;
}

export class ImportGradesDto {
  @ApiProperty({
    description:
      'CSV text. Header: studentId,subject,assessment,score,maxScore[,semesterId,weight,examKind]. ' +
      'For a grade with exams set up, give examKind and semesterId; the exam sets the name and maximum.',
  })
  @IsString()
  @MinLength(1)
  csv!: string;
}
