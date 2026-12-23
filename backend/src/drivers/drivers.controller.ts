import { Body, Controller, Get, Param, Patch, Query, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard, RolesGuard } from '../auth/auth.guards';
import { AuthenticatedUser, Roles } from '../auth/auth.types';
import { UpdateDriverStatusDto } from './dto/update-driver-status.dto';
import { DriversService } from './drivers.service';

@ApiTags('Drivers')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('api/v1/drivers')
export class DriversController {
  constructor(private readonly driversService: DriversService) {}

  @Get(':driverId/location')
  @Roles('DRIVER', 'DISPATCHER', 'ADMIN')
  @ApiOperation({ summary: 'Retrieve the latest (or last known) location for a driver' })
  async getLatestLocation(
    @Param('driverId') driverId: string,
    @Req() req: { user: AuthenticatedUser },
  ) {
    return this.driversService.getDriverLocation(driverId, req.user);
  }

  @Get(':driverId/history')
  @Roles('DRIVER', 'DISPATCHER', 'ADMIN')
  @ApiOperation({ summary: 'Retrieve historical GPS route points for a driver and/or booking' })
  @ApiQuery({ name: 'bookingId', required: false })
  @ApiQuery({ name: 'from', required: false })
  @ApiQuery({ name: 'to', required: false })
  @ApiQuery({ name: 'limit', required: false })
  async getHistory(
    @Param('driverId') driverId: string,
    @Req() req: { user: AuthenticatedUser },
    @Query('bookingId') bookingId?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('limit') limit?: string,
  ) {
    return this.driversService.getDriverHistory(driverId, req.user, {
      bookingId,
      from,
      to,
      limit: limit ? Number(limit) : undefined,
    });
  }

  @Patch(':driverId/status')
  @Roles('DRIVER', 'DISPATCHER', 'ADMIN')
  @ApiOperation({ summary: 'Update driver availability/tracking status' })
  async updateStatus(
    @Param('driverId') driverId: string,
    @Body() dto: UpdateDriverStatusDto,
    @Req() req: { user: AuthenticatedUser },
  ) {
    return this.driversService.updateDriverStatus(driverId, dto, req.user);
  }
}

