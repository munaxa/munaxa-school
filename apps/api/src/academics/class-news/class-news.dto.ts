import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  MinLength,
  ValidateNested,
} from 'class-validator';

export class ClassDayEntryDto {
  @ApiProperty({ example: 'Mathematics' })
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  subject!: string;

  @ApiProperty({ example: 'Study and solve student book pages 91 and 92' })
  @IsString()
  @MinLength(1)
  @MaxLength(2000)
  text!: string;
}

/** One summary written once and saved for each chosen class of a grade. */
export class SaveClassDaysDto {
  @ApiProperty({ example: '2026-12-03' })
  @IsDateString()
  date!: string;

  @ApiProperty({ type: [String], description: 'The classes (sections) it is for' })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(40)
  @IsUUID('all', { each: true })
  sectionIds!: string[];

  @ApiProperty({ type: [ClassDayEntryDto] })
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => ClassDayEntryDto)
  entries!: ClassDayEntryDto[];

  @ApiPropertyOptional({ description: 'A note to parents under the subjects' })
  @IsOptional()
  @IsString()
  @MaxLength(4000)
  noteToParents?: string;

  @ApiPropertyOptional({
    description: 'Send it to students and parents now (once per class and day)',
  })
  @IsOptional()
  @IsBoolean()
  send?: boolean;
}

export class ExamEntryDto {
  @ApiProperty({ example: '2026-12-08' })
  @IsDateString()
  date!: string;

  @ApiProperty({ example: 'Science' })
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  subject!: string;

  @ApiProperty({ example: 'Pages 28 to 58' })
  @IsString()
  @MinLength(1)
  @MaxLength(2000)
  material!: string;
}

export class SaveExamScheduleDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  gradeId!: string;

  @ApiProperty({ example: 'First term final exams 2026/2027' })
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  title!: string;

  @ApiProperty({ type: [ExamEntryDto] })
  @IsArray()
  @ArrayMaxSize(60)
  @ValidateNested({ each: true })
  @Type(() => ExamEntryDto)
  entries!: ExamEntryDto[];
}
