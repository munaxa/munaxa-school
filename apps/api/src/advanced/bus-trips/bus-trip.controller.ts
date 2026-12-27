import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { Permission, PlanFeature } from '@school/domain';
import {
  RequireAnyPermission,
  RequirePermissions,
} from '../../auth/decorators/require-permissions.decorator';
import { FeatureFlagGuard } from '../../feature-flags/feature-flag.guard';
import { FeatureFlagKey, RequireFeature } from '../../feature-flags/require-feature.decorator';
import { RequirePlanFeature } from '../../subscription/require-plan-feature.decorator';
import { BusTripService } from './bus-trip.service';
import {
  SaveSkipDto,
  StartTripDto,
  TripMarksDto,
  TripPointsDto,
  TripRouteDto,
  UndoMarkDto,
} from './bus-trip.dto';

/**
 * The Munaxa Driver app. Only the driver assigned to a bus can start a trip on it, send its
 * positions, and end it. Positions are accepted only during an open trip.
 */
@ApiTags('bus-driver')
@ApiBearerAuth()
@Controller({ path: 'driver', version: '1' })
@UseGuards(FeatureFlagGuard)
@RequireFeature(FeatureFlagKey.BUS_TRACKING)
@RequirePlanFeature(PlanFeature.BUS_TRACKING)
@RequirePermissions(Permission.BUS_DRIVE)
export class DriverController {
  constructor(private readonly service: BusTripService) {}

  @Get('me')
  @ApiOperation({ summary: "The driver's bus(es), route, stops and open trip" })
  me() {
    return this.service.driverHome();
  }

  @Post('trips')
  @ApiOperation({ summary: 'Start a trip on my bus (or resume my open trip)' })
  start(@Body() dto: StartTripDto) {
    return this.service.startTrip(dto);
  }

  @Post('trips/:id/points')
  @HttpCode(200)
  @ApiOperation({ summary: 'Send positions for my open trip (409 = the trip ended: stop sharing)' })
  points(@Param('id', ParseUUIDPipe) id: string, @Body() dto: TripPointsDto) {
    return this.service.addPoints(id, dto);
  }

  @Post('trips/:id/end')
  @HttpCode(200)
  @ApiOperation({ summary: 'End my trip: sharing stops' })
  end(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.endMyTrip(id);
  }

  @Post('trips/:id/route')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Road path from the bus to the stops ahead (drawn on our own map in the app)',
  })
  route(@Param('id', ParseUUIDPipe) id: string, @Body() dto: TripRouteDto) {
    return this.service.tripRoute(id, dto);
  }

  @Get('trips/:id/riders')
  @ApiOperation({
    summary: 'The children of this trip and where each one is (driver or assistant)',
  })
  riders(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.tripRiders(id);
  }

  @Post('trips/:id/marks')
  @HttpCode(200)
  @ApiOperation({ summary: 'Tick children got on, got off or not here (parents are told)' })
  marks(@Param('id', ParseUUIDPipe) id: string, @Body() dto: TripMarksDto) {
    return this.service.addMarks(id, dto);
  }

  @Post('trips/:id/marks/undo')
  @HttpCode(200)
  @ApiOperation({ summary: "Undo a child's wrong tap on this trip" })
  undo(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UndoMarkDto) {
    return this.service.undoMark(id, dto);
  }
}

/** A parent's view of their own child's bus (live only during a trip the child rides). */
@ApiTags('parent-portal')
@ApiBearerAuth()
@Controller({ path: 'parent/bus', version: '1' })
@UseGuards(FeatureFlagGuard)
@RequireFeature(FeatureFlagKey.BUS_TRACKING)
@RequirePlanFeature(PlanFeature.BUS_TRACKING)
@RequireAnyPermission(Permission.TRANSPORT_READ)
export class ParentBusController {
  constructor(private readonly service: BusTripService) {}

  @Get()
  @ApiQuery({ name: 'studentId', required: true })
  @ApiOperation({ summary: "My child's route, stop and live bus position" })
  view(@Query('studentId', ParseUUIDPipe) studentId: string) {
    return this.service.parentView(studentId);
  }

  @Get('skips')
  @ApiQuery({ name: 'studentId', required: true })
  @ApiOperation({ summary: "My child's coming not-riding days" })
  skips(@Query('studentId', ParseUUIDPipe) studentId: string) {
    return this.service.listSkips(studentId);
  }

  @Post('skips')
  @HttpCode(200)
  @ApiOperation({ summary: 'My child is not riding on a day (morning, afternoon or both)' })
  saveSkip(@Body() dto: SaveSkipDto) {
    return this.service.saveSkip(dto);
  }

  @Delete('skips/:id')
  @ApiQuery({ name: 'studentId', required: true })
  @ApiOperation({ summary: 'Remove a not-riding day (my child rides after all)' })
  deleteSkip(
    @Param('id', ParseUUIDPipe) id: string,
    @Query('studentId', ParseUUIDPipe) studentId: string,
  ) {
    return this.service.deleteSkip(studentId, id);
  }
}

/** A student's view of their own bus. */
@ApiTags('student-app')
@ApiBearerAuth()
@Controller({ path: 'me/bus', version: '1' })
@UseGuards(FeatureFlagGuard)
@RequireFeature(FeatureFlagKey.BUS_TRACKING)
@RequirePlanFeature(PlanFeature.BUS_TRACKING)
@RequireAnyPermission(Permission.TIMETABLE_READ)
export class StudentBusController {
  constructor(private readonly service: BusTripService) {}

  @Get()
  @ApiOperation({ summary: 'My route, stop and live bus position' })
  view() {
    return this.service.studentView();
  }
}

/** The office: all buses live, trip history (30 days), and ending a trip a driver forgot. */
@ApiTags('bus-tracking')
@ApiBearerAuth()
@Controller({ path: 'bus', version: '1' })
@UseGuards(FeatureFlagGuard)
@RequireFeature(FeatureFlagKey.BUS_TRACKING)
@RequirePlanFeature(PlanFeature.BUS_TRACKING)
export class BusLiveController {
  constructor(private readonly service: BusTripService) {}

  @Get('live')
  @RequirePermissions(Permission.BUS_READ)
  @ApiOperation({ summary: 'Every bus with its driver and live trip' })
  live() {
    return this.service.liveBuses();
  }

  @Get('trips')
  @RequirePermissions(Permission.BUS_READ)
  @ApiQuery({ name: 'from', required: false, description: 'ISO date-time, default 24 h ago' })
  @ApiQuery({ name: 'to', required: false, description: 'ISO date-time, default now' })
  @ApiQuery({ name: 'busId', required: false })
  trips(
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('busId', new ParseUUIDPipe({ optional: true })) busId?: string,
  ) {
    return this.service.listTrips(from, to, busId);
  }

  @Get('trips/:id/points')
  @RequirePermissions(Permission.BUS_READ)
  @ApiOperation({ summary: "One trip's stored path" })
  points(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.tripPoints(id);
  }

  @Post('trips/:id/end')
  @HttpCode(200)
  @RequirePermissions(Permission.BUS_MANAGE)
  @ApiOperation({ summary: 'End a trip (for example one a driver forgot to end)' })
  end(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.endTripByOffice(id);
  }
}
