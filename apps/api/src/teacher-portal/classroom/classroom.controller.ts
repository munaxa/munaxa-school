import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { Permission } from '@school/domain';
import {
  RequireAnyPermission,
  RequirePermissions,
} from '../../auth/decorators/require-permissions.decorator';
import { ClassroomService } from './classroom.service';
import { LessonPlanDto, UpdateLessonPlanDto } from './classroom.dto';

/** The teacher's class pages: class overview and lesson plans (own classes only). */
@ApiTags('teacher-app')
@ApiBearerAuth()
@Controller({ path: 'teacher', version: '1' })
@RequireAnyPermission(Permission.TIMETABLE_READ, Permission.ATTENDANCE_CREATE)
export class ClassroomController {
  constructor(private readonly service: ClassroomService) {}

  @Get('classes/:sectionId/overview')
  @ApiOperation({ summary: "One of the teacher's classes at a glance" })
  overview(@Param('sectionId', ParseUUIDPipe) sectionId: string) {
    return this.service.overview(sectionId);
  }

  @Get('lesson-plans')
  @ApiQuery({ name: 'from', required: false, description: 'YYYY-MM-DD, default today' })
  @ApiOperation({ summary: "The teacher's own lesson plans for seven days" })
  lessonPlans(@Query('from') from?: string) {
    return this.service.lessonPlans(from);
  }

  @Post('lesson-plans')
  @RequirePermissions(Permission.HOMEWORK_MANAGE)
  @ApiOperation({ summary: 'Plan a lesson for one of the teacher’s classes and subjects' })
  createLessonPlan(@Body() dto: LessonPlanDto) {
    return this.service.createLessonPlan(dto);
  }

  @Patch('lesson-plans/:id')
  @RequirePermissions(Permission.HOMEWORK_MANAGE)
  updateLessonPlan(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateLessonPlanDto) {
    return this.service.updateLessonPlan(id, dto);
  }

  @Delete('lesson-plans/:id')
  @HttpCode(204)
  @RequirePermissions(Permission.HOMEWORK_MANAGE)
  deleteLessonPlan(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.deleteLessonPlan(id);
  }
}
