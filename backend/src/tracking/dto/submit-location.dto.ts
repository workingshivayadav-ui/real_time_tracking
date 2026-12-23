import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsISO8601,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';

export class SubmitLocationDto {
  @ApiProperty({ example: 'DRIVER-001' })
  @IsString()
  driverId!: string;

  @ApiPropertyOptional({ example: 'BOOKING-001', nullable: true })
  @IsOptional()
  @IsString()
  bookingId?: string | null;

  @ApiProperty({ example: 51.5074, minimum: -90, maximum: 90 })
  @Type(() => Number)
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(-90)
  @Max(90)
  latitude!: number;

  @ApiProperty({ example: -0.1278, minimum: -180, maximum: 180 })
  @Type(() => Number)
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(-180)
  @Max(180)
  longitude!: number;

  @ApiPropertyOptional({ example: 8, minimum: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(0)
  accuracy?: number | null;

  @ApiPropertyOptional({ example: 180, minimum: 0, maximum: 360 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(0)
  @Max(360)
  heading?: number | null;

  @ApiPropertyOptional({ example: 12.5, minimum: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(0)
  speed?: number | null;

  @ApiProperty({ example: '2026-12-23T12:00:00Z' })
  @IsISO8601({ strict: true })
  recordedAt!: string;
}

export class SubmitLocationBatchDto {
  @ApiProperty({ type: [SubmitLocationDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => SubmitLocationDto)
  updates!: SubmitLocationDto[];
}

