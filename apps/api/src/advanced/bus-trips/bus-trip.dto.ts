import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsBoolean,
  IsDateString,
  IsIn,
  IsLatitude,
  IsLongitude,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import { MARK_KINDS, MAX_POINTS_PER_UPLOAD, type MarkKind } from './bus-trip.logic';

export class StartTripDto {
  @ApiProperty()
  @IsUUID()
  busId!: string;

  @ApiPropertyOptional({
    enum: [0, 1, 2],
    description: '0 the morning trip, 1 the afternoon 1st trip, 2 the afternoon 2nd trip.',
  })
  @IsOptional()
  @IsIn([0, 1, 2])
  tripRound?: number;
}

export class TripPointDto {
  @ApiProperty({ example: 31.9539 })
  @IsLatitude()
  lat!: number;

  @ApiProperty({ example: 35.9106 })
  @IsLongitude()
  lng!: number;

  @ApiProperty({ description: 'When the phone took the position (ISO 8601).' })
  @IsDateString({ strict: true })
  at!: string;

  @ApiPropertyOptional({ description: 'Accuracy in metres.' })
  @IsOptional()
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(0)
  @Max(100_000)
  accuracy?: number;

  @ApiPropertyOptional({ description: 'Speed in metres per second.' })
  @IsOptional()
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(0)
  @Max(100)
  speed?: number;

  @ApiPropertyOptional({ description: 'Heading in degrees from north.' })
  @IsOptional()
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(0)
  @Max(360)
  heading?: number;
}

export class TripPointsDto {
  @ApiProperty({ type: [TripPointDto] })
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_POINTS_PER_UPLOAD)
  @ValidateNested({ each: true })
  @Type(() => TripPointDto)
  points!: TripPointDto[];
}

export class TripMarkDto {
  @ApiProperty()
  @IsUUID()
  studentId!: string;

  @ApiProperty({ enum: MARK_KINDS, description: 'on: got on · off: got off · not_here' })
  @IsIn(MARK_KINDS)
  kind!: MarkKind;

  @ApiProperty({ description: 'When the tap was made on the phone (ISO 8601).' })
  @IsDateString({ strict: true })
  at!: string;

  @ApiProperty({ description: "The phone's own id for this tap (a resend is stored once)." })
  @IsString()
  @Length(8, 80)
  clientRef!: string;
}

export class TripMarksDto {
  @ApiProperty({ type: [TripMarkDto] })
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => TripMarkDto)
  marks!: TripMarkDto[];
}

export class UndoMarkDto {
  @ApiProperty()
  @IsUUID()
  studentId!: string;

  @ApiProperty({ enum: MARK_KINDS })
  @IsIn(MARK_KINDS)
  kind!: MarkKind;
}

export class SaveSkipDto {
  @ApiProperty()
  @IsUUID()
  studentId!: string;

  @ApiProperty({ example: '2026-12-28', description: 'The school day (YYYY-MM-DD).' })
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  date!: string;

  @ApiProperty()
  @IsBoolean()
  morning!: boolean;

  @ApiProperty()
  @IsBoolean()
  afternoon!: boolean;

  @ApiPropertyOptional({ description: 'Remind me that day (default yes).' })
  @IsOptional()
  @IsBoolean()
  remind?: boolean;
}

/** Where the bus is now and the stops still ahead, in order (Driver app directions). */
export class TripRouteDto {
  @ApiProperty()
  @IsLatitude()
  lat!: number;

  @ApiProperty()
  @IsLongitude()
  lng!: number;

  @ApiProperty({
    type: [String],
    description: "The stops ahead in driving order: a shared stop's id or home:<studentId>.",
  })
  @ArrayMinSize(1)
  @ArrayMaxSize(20)
  @IsString({ each: true })
  @Length(1, 60, { each: true })
  stops!: string[];
}
