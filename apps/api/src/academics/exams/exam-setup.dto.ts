import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsBoolean,
  IsIn,
  IsNumber,
  IsUUID,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import type { ExamKind } from '@prisma/client';
import { EXAM_KINDS } from './exam-kinds';

export class GradeExamInputDto {
  @ApiProperty({ enum: EXAM_KINDS })
  @IsIn([...EXAM_KINDS])
  kind!: ExamKind;

  @ApiProperty()
  @IsBoolean()
  enabled!: boolean;

  @ApiProperty({ example: 20, description: 'The mark this exam is out of' })
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(1)
  @Max(1000)
  maxMark!: number;
}

export class GradeExamsInputDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  gradeId!: string;

  @ApiProperty({ type: [GradeExamInputDto] })
  @ValidateNested({ each: true })
  @Type(() => GradeExamInputDto)
  @ArrayMinSize(4)
  @ArrayMaxSize(4)
  exams!: GradeExamInputDto[];
}

export class SaveExamSetupDto {
  @ApiProperty({ type: [GradeExamsInputDto] })
  @ValidateNested({ each: true })
  @Type(() => GradeExamsInputDto)
  @ArrayMinSize(1)
  @ArrayMaxSize(200)
  grades!: GradeExamsInputDto[];
}
