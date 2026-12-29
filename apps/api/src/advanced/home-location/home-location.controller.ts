import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { Permission, PlanFeature } from '@school/domain';
import { RequireAnyPermission } from '../../auth/decorators/require-permissions.decorator';
import { FeatureFlagGuard } from '../../feature-flags/feature-flag.guard';
import { FeatureFlagKey, RequireFeature } from '../../feature-flags/require-feature.decorator';
import { RequirePlanFeature } from '../../subscription/require-plan-feature.decorator';
import { HomeDecisionDto, HomePointDto, ParentHomePointDto } from './home-location.dto';
import { HomeLocationService } from './home-location.service';

/**
 * The office sets where a child lives (at registration the parent points at the map on the
 * office's screen). Drivers never set it. Rules: docs/security/bus-tracking.md.
 */
@ApiTags('bus-tracking')
@ApiBearerAuth()
@Controller({ path: 'bus/home-locations', version: '1' })
@UseGuards(FeatureFlagGuard)
@RequireFeature(FeatureFlagKey.BUS_TRACKING)
@RequirePlanFeature(PlanFeature.BUS_TRACKING)
export class HomeLocationController {
  constructor(private readonly service: HomeLocationService) {}

  // Office roles only: a bus assistant or anyone with bus:read alone sees no home (security
  // review H-1). The driver sees homes only through their own trip.
  @Get('review')
  @RequireAnyPermission(Permission.BUS_ASSIGN, Permission.BUS_MANAGE)
  @ApiOperation({ summary: 'Homes sent or moved by parents, for the office to look at' })
  review() {
    return this.service.review();
  }

  @Get('students/:studentId')
  @RequireAnyPermission(Permission.BUS_ASSIGN, Permission.BUS_MANAGE)
  @ApiOperation({ summary: "A student's home location" })
  get(@Param('studentId', ParseUUIDPipe) studentId: string) {
    return this.service.officeGet(studentId);
  }

  @Put('students/:studentId')
  @RequireAnyPermission(Permission.BUS_ASSIGN, Permission.BUS_MANAGE)
  @ApiOperation({ summary: "Save a student's home location (the parent points at the map)" })
  save(@Param('studentId', ParseUUIDPipe) studentId: string, @Body() dto: HomePointDto) {
    return this.service.officeSave(studentId, dto.lat, dto.lng);
  }

  @Post('students/:studentId/confirm')
  @HttpCode(200)
  @RequireAnyPermission(Permission.BUS_ASSIGN, Permission.BUS_MANAGE)
  @ApiOperation({ summary: "Approve a parent's waiting home location (drivers use it from now)" })
  confirm(@Param('studentId', ParseUUIDPipe) studentId: string, @Body() dto: HomeDecisionDto) {
    return this.service.officeConfirm(studentId, dto.requestedAt);
  }

  @Post('students/:studentId/refuse')
  @HttpCode(200)
  @RequireAnyPermission(Permission.BUS_ASSIGN, Permission.BUS_MANAGE)
  @ApiOperation({ summary: "Refuse a parent's waiting home location (drivers keep the approved)" })
  refuse(@Param('studentId', ParseUUIDPipe) studentId: string, @Body() dto: HomeDecisionDto) {
    return this.service.officeRefuse(studentId, dto.requestedAt);
  }

  @Delete('students/:studentId')
  @HttpCode(204)
  @RequireAnyPermission(Permission.BUS_ASSIGN, Permission.BUS_MANAGE)
  @ApiOperation({ summary: "Remove a student's home location" })
  async remove(@Param('studentId', ParseUUIDPipe) studentId: string) {
    await this.service.officeRemove(studentId);
  }
}

/**
 * A parent sends or moves their own child's home, within 2 km of the office's point. Every change
 * waits for the school (owner, 29 Dec 2026).
 */
@ApiTags('parent-portal')
@ApiBearerAuth()
@Controller({ path: 'parent/home-location', version: '1' })
@UseGuards(FeatureFlagGuard)
@RequireFeature(FeatureFlagKey.BUS_TRACKING)
@RequirePlanFeature(PlanFeature.BUS_TRACKING)
@RequireAnyPermission(Permission.TRANSPORT_READ)
export class ParentHomeLocationController {
  constructor(private readonly service: HomeLocationService) {}

  @Get()
  @ApiQuery({ name: 'studentId', required: true })
  @ApiOperation({ summary: "My child's home location" })
  get(@Query('studentId', ParseUUIDPipe) studentId: string) {
    return this.service.parentGet(studentId);
  }

  @Put()
  @ApiOperation({ summary: "Ask to set or move my child's home (waits for the school, 2 km)" })
  save(@Body() dto: ParentHomePointDto) {
    return this.service.parentSave(dto.studentId, dto.lat, dto.lng);
  }
}
