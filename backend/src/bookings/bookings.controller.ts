import { Body, Controller, Get, Param, Post, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard, RolesGuard } from '../auth/auth.guards';
import { AuthenticatedUser, Roles } from '../auth/auth.types';
import { BookingsService } from './bookings.service';
import { CreateBookingDto } from './dto/create-booking.dto';

@ApiTags('Bookings')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('api/v1/bookings')
export class BookingsController {
  constructor(private readonly bookingsService: BookingsService) {}

  @Get()
  @Roles('DRIVER', 'DISPATCHER', 'ADMIN')
  @ApiOperation({ summary: 'List bookings (scoped to driver if role is DRIVER)' })
  async list(@Req() req: { user: AuthenticatedUser }) {
    return { bookings: await this.bookingsService.listBookings(req.user) };
  }

  @Get('my-active')
  @Roles('DRIVER')
  @ApiOperation({ summary: 'Get the authenticated driver’s current active booking' })
  async myActive(@Req() req: { user: AuthenticatedUser }) {
    return this.bookingsService.getMyActiveBooking(req.user);
  }

  @Post()
  @Roles('DISPATCHER', 'ADMIN')
  @ApiOperation({ summary: 'Assign a new booking to a chauffeur' })
  async create(@Body() dto: CreateBookingDto) {
    return this.bookingsService.createBooking(dto);
  }

  @Post(':bookingId/start')
  @Roles('DRIVER', 'DISPATCHER', 'ADMIN')
  @ApiOperation({ summary: 'Start an assigned booking and activate GPS tracking state' })
  async start(
    @Param('bookingId') bookingId: string,
    @Req() req: { user: AuthenticatedUser },
  ) {
    return this.bookingsService.startBooking(bookingId, req.user);
  }

  @Post(':bookingId/complete')
  @Roles('DRIVER', 'DISPATCHER', 'ADMIN')
  @ApiOperation({ summary: 'Complete a booking and automatically stop active GPS tracking' })
  async complete(
    @Param('bookingId') bookingId: string,
    @Req() req: { user: AuthenticatedUser },
  ) {
    return this.bookingsService.completeBooking(bookingId, req.user);
  }
}

