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
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Permission, PlanFeature } from '@school/domain';
import {
  RequireAnyPermission,
  RequirePermissions,
} from '../../auth/decorators/require-permissions.decorator';
import { FeatureFlagGuard } from '../../feature-flags/feature-flag.guard';
import { FeatureFlagKey, RequireFeature } from '../../feature-flags/require-feature.decorator';
import { RequirePlanFeature } from '../../subscription/require-plan-feature.decorator';
import { SaveRouteOrderDto, SchoolPointDto } from './route-order.dto';
import { RouteOrderService } from './route-order.service';

/**
 * "Draw best route" (owner, 27 Dec 2026): the office marks the school once, asks for the best
 * order of a route's stops and homes by driving time, may move points, and saves it. Office roles
 * only (the list holds children's homes, security review H-1 of the home locations).
 */
@ApiTags('bus-tracking')
@ApiBearerAuth()
@Controller({ path: 'bus', version: '1' })
@UseGuards(FeatureFlagGuard)
@RequireFeature(FeatureFlagKey.BUS_TRACKING)
@RequirePlanFeature(PlanFeature.BUS_TRACKING)
export class RouteOrderController {
  constructor(private readonly service: RouteOrderService) {}

  @Put('school-location')
  @RequirePermissions(Permission.BUS_MANAGE)
  @ApiOperation({ summary: 'Mark where the school is (routes end there)' })
  setSchool(@Body() dto: SchoolPointDto) {
    return this.service.setSchool(dto.lat, dto.lng);
  }

  @Get('routes/:routeId/order')
  @RequireAnyPermission(Permission.BUS_ASSIGN, Permission.BUS_MANAGE)
  @ApiOperation({ summary: "A route's stops and homes in the order drivers follow" })
  get(@Param('routeId', ParseUUIDPipe) routeId: string) {
    return this.service.get(routeId);
  }

  @Post('routes/:routeId/order/draw')
  @HttpCode(200)
  @RequirePermissions(Permission.BUS_MANAGE)
  @ApiOperation({ summary: 'Work out the best order by driving time (not saved)' })
  draw(@Param('routeId', ParseUUIDPipe) routeId: string) {
    return this.service.draw(routeId);
  }

  @Put('routes/:routeId/order')
  @RequirePermissions(Permission.BUS_MANAGE)
  @ApiOperation({ summary: "Save the route's order (drivers follow it)" })
  save(@Param('routeId', ParseUUIDPipe) routeId: string, @Body() dto: SaveRouteOrderDto) {
    return this.service.save(routeId, dto.keys);
  }

  @Delete('routes/:routeId/order')
  @RequirePermissions(Permission.BUS_MANAGE)
  @ApiOperation({ summary: 'Stop using a saved order (back to the nearest-stop order)' })
  clear(@Param('routeId', ParseUUIDPipe) routeId: string) {
    return this.service.clear(routeId);
  }
}
