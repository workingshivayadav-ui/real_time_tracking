import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard, RolesGuard } from '../auth/auth.guards';
import { Roles } from '../auth/auth.types';
import { DispatchService } from './dispatch.service';

@ApiTags('Dispatch Dashboard')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('api/v1/dispatch')
export class DispatchController {
  constructor(private readonly dispatchService: DispatchService) {}

  @Get('live-drivers')
  @Roles('DISPATCHER', 'ADMIN')
  @ApiOperation({
    summary: 'List all fleet drivers with latest location, active booking, geofences, and ETA',
  })
  @ApiQuery({ name: 'status', required: false, enum: ['ALL', 'AVAILABLE', 'EN_ROUTE', 'ON_TRIP', 'OFFLINE'] })
  @ApiQuery({ name: 'search', required: false })
  async getLiveDrivers(
    @Query('status') status?: string,
    @Query('search') search?: string,
  ) {
    return this.dispatchService.getLiveDrivers({ status, search });
  }

  @Get('geofences')
  @Roles('DISPATCHER', 'ADMIN', 'DRIVER')
  @ApiOperation({ summary: 'List configured chauffeur geofence zones' })
  async getGeofences() {
    return { geofences: await this.dispatchService.getGeofences() };
  }
}

