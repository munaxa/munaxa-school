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
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { Permission } from '@school/domain';
import {
  RequireAnyPermission,
  RequirePermissions,
} from '../../auth/decorators/require-permissions.decorator';
import { ClassTimesService } from './class-times.service';
import { CreateClassTimesDto, SaveClassTimesDto } from './class-times.dto';

@ApiTags('schedule')
@ApiBearerAuth()
@Controller({ path: 'schedule/class-times', version: '1' })
export class ClassTimesController {
  constructor(private readonly service: ClassTimesService) {}

  @Get()
  @RequireAnyPermission(Permission.TIMETABLE_MANAGE, Permission.TIMETABLE_READ)
  @ApiQuery({ name: 'campusId', required: true })
  @ApiOperation({ summary: "A campus's class times and its grades" })
  list(@Query('campusId', ParseUUIDPipe) campusId: string) {
    return this.service.list(campusId);
  }

  @Post()
  @RequirePermissions(Permission.TIMETABLE_MANAGE)
  @ApiOperation({ summary: 'Add class times for one or more grades' })
  create(@Body() dto: CreateClassTimesDto) {
    return this.service.create(dto);
  }

  @Put(':id')
  @RequirePermissions(Permission.TIMETABLE_MANAGE)
  @ApiOperation({ summary: 'Change class times and the grades that follow them' })
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: SaveClassTimesDto) {
    return this.service.update(id, dto);
  }

  @Delete(':id')
  @HttpCode(204)
  @RequirePermissions(Permission.TIMETABLE_MANAGE)
  @ApiOperation({ summary: 'Delete class times (timetables keep the times they have)' })
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.remove(id);
  }
}
