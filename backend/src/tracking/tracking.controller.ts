import { Body, Controller, HttpCode, HttpStatus, Post, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard, RolesGuard } from '../auth/auth.guards';
import { AuthenticatedUser, Roles } from '../auth/auth.types';
import { SubmitLocationBatchDto, SubmitLocationDto } from './dto/submit-location.dto';
import { TrackingService } from './tracking.service';

@ApiTags('Driver GPS Telemetry')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('api/v1/drivers')
export class TrackingController {
  constructor(private readonly trackingService: TrackingService) {}

  @Post('location')
  @HttpCode(HttpStatus.OK)
  @Roles('DRIVER', 'DISPATCHER', 'ADMIN')
  @ApiOperation({ summary: 'Submit a single real-time GPS coordinate update from a driver device' })
  async submitLocation(
    @Body() dto: SubmitLocationDto,
    @Req() req: { user: AuthenticatedUser },
  ) {
    return this.trackingService.ingestLocation(dto, req.user);
  }

  @Post('location/batch')
  @HttpCode(HttpStatus.OK)
  @Roles('DRIVER', 'DISPATCHER', 'ADMIN')
  @ApiOperation({
    summary: 'Flush buffered offline GPS coordinates in chronological order after network recovery',
  })
  async submitBatch(
    @Body() dto: SubmitLocationBatchDto,
    @Req() req: { user: AuthenticatedUser },
  ) {
    return this.trackingService.ingestBatch(dto.updates, req.user);
  }
}

