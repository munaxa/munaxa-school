import { ApiProperty } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  IsArray,
  IsLatitude,
  IsLongitude,
  IsString,
  MaxLength,
} from 'class-validator';

/** Where the school building is (the office clicks the map once). */
export class SchoolPointDto {
  @ApiProperty({ example: 31.9539 })
  @IsLatitude()
  lat!: number;

  @ApiProperty({ example: 35.9106 })
  @IsLongitude()
  lng!: number;
}

/** The office's order: every stop and home of the route, in morning pickup order. */
export class SaveRouteOrderDto {
  @ApiProperty({ type: [String], description: 'Stop ids and "home:<studentId>" keys' })
  @IsArray()
  @ArrayMaxSize(500)
  @IsString({ each: true })
  @MaxLength(60, { each: true })
  keys!: string[];
}
