import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsIn, IsOptional } from 'class-validator';

export class UpdateDriverStatusDto {
  @ApiProperty({ enum: ['OFFLINE', 'AVAILABLE', 'EN_ROUTE', 'ON_TRIP'] })
  @IsIn(['OFFLINE', 'AVAILABLE', 'EN_ROUTE', 'ON_TRIP'])
  status!: 'OFFLINE' | 'AVAILABLE' | 'EN_ROUTE' | 'ON_TRIP';

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isTracking?: boolean;
}

