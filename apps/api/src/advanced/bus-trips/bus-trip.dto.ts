import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsDateString,
  IsIn,
  IsLatitude,
  IsLongitude,
  IsNumber,
  IsOptional,
  IsUUID,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import { MAX_POINTS_PER_UPLOAD } from './bus-trip.logic';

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
