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
  Put,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { Permission } from '@school/domain';
import {
  RequireAnyPermission,
  RequirePermissions,
} from '../auth/decorators/require-permissions.decorator';
import { TeacherPortalService } from './teacher-portal.service';
import {
  ClassMessageDto,
  SaveClassGradesDto,
  SaveHandInsDto,
  TeacherHomeworkDto,
  UpdateTeacherHomeworkDto,
} from './teacher-portal.dto';

/**
 * The teacher app (H-6). Every endpoint resolves the signed-in teacher from `Teacher.userId` and
 * returns or changes only the classes they teach. Callers without a linked Teacher profile get 403.
 */
@ApiTags('teacher-app')
@ApiBearerAuth()
@Controller({ path: 'teacher', version: '1' })
@RequireAnyPermission(Permission.TIMETABLE_READ, Permission.ATTENDANCE_CREATE)
export class TeacherPortalController {
  constructor(private readonly service: TeacherPortalService) {}

  @Get('me')
  @ApiOperation({ summary: "The signed-in teacher's profile" })
  me() {
    return this.service.me();
  }

  @Get('classes')
  @ApiOperation({ summary: 'The classes this teacher teaches, with their subjects' })
  classes() {
    return this.service.classes();
  }

  @Get('classes/:sectionId/students')
  @ApiOperation({ summary: "One of the teacher's classes: its students" })
  roster(@Param('sectionId', ParseUUIDPipe) sectionId: string) {
    return this.service.roster(sectionId);
  }

  @Get('timetable')
  @RequirePermissions(Permission.TIMETABLE_READ)
  @ApiQuery({ name: 'date', required: false, description: 'YYYY-MM-DD, default today' })
  @ApiOperation({ summary: "The teacher's lessons for one day (with the live class for today)" })
  day(@Query('date') date?: string) {
    return this.service.day(date);
  }

  @Get('timetable/week')
  @RequirePermissions(Permission.TIMETABLE_READ)
  @ApiQuery({ name: 'from', required: false, description: 'YYYY-MM-DD, default today' })
  @ApiOperation({ summary: "The teacher's lessons for seven days" })
  week(@Query('from') from?: string) {
    return this.service.week(from);
  }

  @Get('homework')
  @RequirePermissions(Permission.HOMEWORK_READ)
  @ApiQuery({ name: 'sectionId', required: false })
  @ApiOperation({ summary: "Homework in the teacher's classes" })
  homework(@Query('sectionId', new ParseUUIDPipe({ optional: true })) sectionId?: string) {
    return this.service.listHomework(sectionId);
  }

  @Post('homework')
  @RequirePermissions(Permission.HOMEWORK_MANAGE)
  @ApiOperation({ summary: 'Set homework for one of the teacher’s classes' })
  createHomework(@Body() dto: TeacherHomeworkDto) {
    return this.service.createHomework(dto);
  }

  @Patch('homework/:id')
  @RequirePermissions(Permission.HOMEWORK_MANAGE)
  updateHomework(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateTeacherHomeworkDto) {
    return this.service.updateHomework(id, dto);
  }

  @Delete('homework/:id')
  @HttpCode(204)
  @RequirePermissions(Permission.HOMEWORK_MANAGE)
  deleteHomework(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.deleteHomework(id);
  }

  @Get('homework/:id/hand-ins')
  @RequirePermissions(Permission.HOMEWORK_MANAGE)
  @ApiOperation({ summary: 'Who handed in one homework (the class list with each mark)' })
  handIns(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.handIns(id);
  }

  @Put('homework/:id/hand-ins')
  @RequirePermissions(Permission.HOMEWORK_MANAGE)
  @ApiOperation({
    summary:
      'Mark students handed in, late, missing or excused; parents of missing students are told once',
  })
  saveHandIns(@Param('id', ParseUUIDPipe) id: string, @Body() dto: SaveHandInsDto) {
    return this.service.saveHandIns(id, dto);
  }

  @Get('classes/:sectionId/grades')
  @RequirePermissions(Permission.GRADE_READ)
  @ApiQuery({ name: 'subject', required: false })
  @ApiQuery({ name: 'assessment', required: false })
  @ApiQuery({ name: 'semesterId', required: false })
  @ApiOperation({ summary: "Grades in one of the teacher's classes (their subjects only)" })
  grades(
    @Param('sectionId', ParseUUIDPipe) sectionId: string,
    @Query('subject') subject?: string,
    @Query('assessment') assessment?: string,
    @Query('semesterId', new ParseUUIDPipe({ optional: true })) semesterId?: string,
  ) {
    return this.service.classGrades(sectionId, { subject, assessment, semesterId });
  }

  @Put('classes/:sectionId/grades')
  @RequirePermissions(Permission.GRADE_IMPORT)
  @ApiOperation({ summary: 'Enter or correct one assessment for the class (all or nothing)' })
  saveGrades(
    @Param('sectionId', ParseUUIDPipe) sectionId: string,
    @Body() dto: SaveClassGradesDto,
  ) {
    return this.service.saveGrades(sectionId, dto);
  }

  @Get('classes/:sectionId/behavior')
  @RequirePermissions(Permission.BEHAVIOR_MANAGE)
  @ApiOperation({ summary: 'Behaviour notes this teacher wrote in one of their classes (30 days)' })
  behavior(@Param('sectionId', ParseUUIDPipe) sectionId: string) {
    return this.service.myBehaviorNotes(sectionId);
  }

  @Get('messages/sent')
  @RequirePermissions(Permission.NOTIFICATION_SEND)
  @ApiOperation({ summary: 'Messages this teacher sent to their classes' })
  sent() {
    return this.service.sentMessages();
  }

  @Post('messages')
  @RequirePermissions(Permission.NOTIFICATION_SEND)
  @ApiOperation({ summary: "Message one of the teacher's classes (students and their parents)" })
  send(@Body() dto: ClassMessageDto) {
    return this.service.sendClassMessage(dto);
  }
}
