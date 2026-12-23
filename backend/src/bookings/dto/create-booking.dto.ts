import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsNumber, IsOptional, IsString, Max, Min } from 'class-validator';

export class CreateBookingDto {
  @ApiPropertyOptional({ example: 'BOOKING-101' })
  @IsOptional()
  @IsString()
  id?: string;

  @ApiProperty({ example: 'DRIVER-001' })
  @IsString()
  driverId!: string;

  @ApiProperty({ example: 'Eleanor Vance' })
  @IsString()
  passengerName!: string;

  @ApiProperty({ example: 'The Langham, Regent Street, London' })
  @IsString()
  pickupAddress!: string;

  @ApiProperty({ example: 51.5178 })
  @Type(() => Number)
  @IsNumber()
  @Min(-90)
  @Max(90)
  pickupLat!: number;

  @ApiProperty({ example: -0.1438 })
  @Type(() => Number)
  @IsNumber()
  @Min(-180)
  @Max(180)
  pickupLng!: number;

  @ApiProperty({ example: 'Heathrow Terminal 5' })
  @IsString()
  dropoffAddress!: string;

  @ApiProperty({ example: 51.4700 })
  @Type(() => Number)
  @IsNumber()
  @Min(-90)
  @Max(90)
  dropoffLat!: number;

  @ApiProperty({ example: -0.4880 })
  @Type(() => Number)
  @IsNumber()
  @Min(-180)
  @Max(180)
  dropoffLng!: number;
}

