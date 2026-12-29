import { ApiProperty } from '@nestjs/swagger';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsISO8601, IsLatitude, IsLongitude, IsOptional, IsUUID } from 'class-validator';

/** A point on the map: where the child lives. */
export class HomePointDto {
  @ApiProperty({ example: 31.9539 })
  @IsLatitude()
  lat!: number;

  @ApiProperty({ example: 35.9106 })
  @IsLongitude()
  lng!: number;
}

/** The parent's change the office looked at (its `pending.requestedAt`). */
export class HomeDecisionDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsISO8601()
  requestedAt?: string;
}

/** A parent sends or moves their own child's home (within 2 km of the office's point). */
export class ParentHomePointDto extends HomePointDto {
  @ApiProperty()
  @IsUUID()
  studentId!: string;
}
