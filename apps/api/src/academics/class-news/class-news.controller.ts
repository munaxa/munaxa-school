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
import { RequirePermissions } from '../../auth/decorators/require-permissions.decorator';
import { ClassNewsService } from './class-news.service';
import { SaveClassDaysDto, SaveExamScheduleDto } from './class-news.dto';

/** The office's daily class summaries (what each class studied today). */
@ApiTags('class-days')
@ApiBearerAuth()
@Controller({ path: 'class-days', version: '1' })
@RequirePermissions(Permission.ANNOUNCEMENT_MANAGE)
export class ClassDaysController {
  constructor(private readonly service: ClassNewsService) {}

  @Get()
  @ApiQuery({ name: 'date', required: true, description: 'YYYY-MM-DD' })
  @ApiQuery({ name: 'gradeId', required: false })
  @ApiOperation({ summary: 'The summaries written for one day' })
  list(@Query('date') date: string, @Query('gradeId') gradeId?: string) {
    return this.service.listClassDays(date ?? '', gradeId);
  }

  @Post()
  @ApiOperation({ summary: 'Write one summary for the chosen classes, and send it if asked' })
  save(@Body() dto: SaveClassDaysDto) {
    return this.service.saveClassDays(dto);
  }

  @Delete(':id')
  @HttpCode(204)
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.deleteClassDay(id);
  }
}

/** Each grade's exam timetable, written and published by the office. */
@ApiTags('exam-schedules')
@ApiBearerAuth()
@Controller({ path: 'exam-schedules', version: '1' })
@RequirePermissions(Permission.TIMETABLE_MANAGE)
export class ExamSchedulesController {
  constructor(private readonly service: ClassNewsService) {}

  @Get()
  @ApiQuery({ name: 'gradeId', required: false })
  list(@Query('gradeId') gradeId?: string) {
    return this.service.listExamSchedules(gradeId);
  }

  @Post()
  create(@Body() dto: SaveExamScheduleDto) {
    return this.service.createExamSchedule(dto);
  }

  @Put(':id')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: SaveExamScheduleDto) {
    return this.service.updateExamSchedule(id, dto);
  }

  @Post(':id/publish')
  @ApiOperation({ summary: 'Publish to the grade’s students and parents (one alert)' })
  publish(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.publishExamSchedule(id);
  }

  @Delete(':id')
  @HttpCode(204)
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.deleteExamSchedule(id);
  }
}
