import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { Permission } from '@school/domain';
import { RequirePermissions } from '../../auth/decorators/require-permissions.decorator';
import { StudentAttendanceService } from './student-attendance.service';
import { AbsenceAlertService } from './absence-alert.service';
import { BulkMarkDto, QrMarkDto } from './student-attendance.dto';

@ApiTags('attendance')
@ApiBearerAuth()
@Controller({ path: 'attendance/students', version: '1' })
export class StudentAttendanceController {
  constructor(
    private readonly service: StudentAttendanceService,
    private readonly alerts: AbsenceAlertService,
  ) {}

  @Get('absence-alerts/held')
  @RequirePermissions(Permission.ATTENDANCE_CONFIGURE)
  @ApiOperation({
    summary:
      "Today's absence alerts held for the office: marked absent, but the driver had them on the bus",
  })
  heldAlerts() {
    return this.alerts.held();
  }

  @Post('absence-alerts/:id/send')
  @HttpCode(200)
  @RequirePermissions(Permission.ATTENDANCE_CONFIGURE)
  @ApiOperation({ summary: "Send a held absence alert to the student's parents now" })
  sendHeld(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.alerts.resolveHeld(id, 'send');
  }

  @Post('absence-alerts/:id/dismiss')
  @HttpCode(200)
  @RequirePermissions(Permission.ATTENDANCE_CONFIGURE)
  @ApiOperation({ summary: 'Close a held absence alert without telling the parents' })
  dismissHeld(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.alerts.resolveHeld(id, 'dismiss');
  }

  @Post('bulk')
  @HttpCode(200)
  @RequirePermissions(Permission.ATTENDANCE_CREATE)
  @ApiOperation({ summary: 'Idempotent bulk attendance marking (offline-sync target)' })
  bulk(@Body() dto: BulkMarkDto) {
    return this.service.bulkMark(dto);
  }

  @Post('qr')
  @HttpCode(200)
  @RequirePermissions(Permission.ATTENDANCE_CREATE)
  @ApiOperation({ summary: 'Mark attendance by scanning a student QR code' })
  qr(@Body() dto: QrMarkDto) {
    return this.service.markByQr(dto);
  }

  @Get('current-class')
  @RequirePermissions(Permission.ATTENDANCE_READ)
  @ApiQuery({ name: 'sectionId', required: true })
  @ApiOperation({ summary: 'The current class for a section (from the published timetable)' })
  currentClass(@Query('sectionId') sectionId: string) {
    return this.service.currentClass(sectionId);
  }

  @Get()
  @RequirePermissions(Permission.ATTENDANCE_READ)
  @ApiQuery({ name: 'sectionId', required: true })
  @ApiQuery({ name: 'date', required: true })
  @ApiQuery({ name: 'classNumber', required: false })
  list(
    @Query('sectionId') sectionId: string,
    @Query('date') date: string,
    @Query('classNumber') classNumber?: string,
  ) {
    return this.service.listForSection(
      sectionId,
      date,
      classNumber !== undefined ? Number(classNumber) : undefined,
    );
  }

  @Get('summary')
  @RequirePermissions(Permission.ATTENDANCE_READ)
  @ApiQuery({ name: 'sectionId', required: true })
  @ApiQuery({ name: 'date', required: true })
  @ApiQuery({ name: 'classNumber', required: false })
  @ApiOperation({ summary: 'Attendance dashboard summary for a section/date' })
  summary(
    @Query('sectionId') sectionId: string,
    @Query('date') date: string,
    @Query('classNumber') classNumber?: string,
  ) {
    return this.service.summary(
      sectionId,
      date,
      classNumber !== undefined ? Number(classNumber) : 0,
    );
  }

  @Get(':studentId/history')
  @RequirePermissions(Permission.ATTENDANCE_READ)
  @ApiQuery({ name: 'from', required: false })
  @ApiQuery({ name: 'to', required: false })
  @ApiOperation({ summary: 'Student attendance history (parent/student view)' })
  history(
    @Param('studentId') studentId: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.service.studentHistory(studentId, from, to);
  }
}
