import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { CLASS_TIMES_LIMITS as L } from './class-times';

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

export class ClassBreakDto {
  @ApiProperty({ enum: ['BREAK', 'LUNCH'] })
  @IsIn(['BREAK', 'LUNCH'])
  kind!: 'BREAK' | 'LUNCH';

  @ApiProperty({ example: 3, description: 'The class the break comes after' })
  @IsInt()
  @Min(1)
  @Max(L.maxClasses - 1)
  afterClass!: number;

  @ApiProperty({ example: 30 })
  @IsInt()
  @Min(L.minBreakMinutes)
  @Max(L.maxBreakMinutes)
  minutes!: number;
}

export class SaveClassTimesDto {
  @ApiProperty({ example: 'Grades 1 to 3' })
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  name!: string;

  @ApiProperty({ example: '08:00' })
  @Matches(HHMM, { message: 'firstClassStart must be HH:MM' })
  firstClassStart!: string;

  @ApiProperty({ example: 7 })
  @IsInt()
  @Min(1)
  @Max(L.maxClasses)
  classCount!: number;

  @ApiProperty({ example: 45 })
  @IsInt()
  @Min(L.minClassMinutes)
  @Max(L.maxClassMinutes)
  classMinutes!: number;

  @ApiPropertyOptional({ example: 5, default: 0 })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(L.maxBetweenMinutes)
  minutesBetweenClasses?: number;

  @ApiProperty({ type: [ClassBreakDto] })
  @IsArray()
  @ArrayMaxSize(L.maxClasses)
  @ValidateNested({ each: true })
  @Type(() => ClassBreakDto)
  breaks!: ClassBreakDto[];

  @ApiProperty({ type: [String], description: 'Grades that follow these class times' })
  @IsArray()
  @ArrayMaxSize(100)
  @IsUUID('all', { each: true })
  gradeIds!: string[];
}

export class CreateClassTimesDto extends SaveClassTimesDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  campusId!: string;
}

export class ApplyClassTimesDto {
  @ApiProperty({ format: 'uuid', description: 'The classroom whose timetable is changed' })
  @IsUUID()
  sectionId!: string;

  @ApiPropertyOptional({
    description: 'false (default): only count what would change; true: change it',
  })
  @IsOptional()
  @IsBoolean()
  confirm?: boolean;
}
