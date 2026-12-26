import { Body, Controller, Get, ParseUUIDPipe, Put, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { Permission } from '@school/domain';
import { RequirePermissions } from '../../auth/decorators/require-permissions.decorator';
import { ExamSetupService } from './exam-setup.service';
import { SaveExamSetupDto } from './exam-setup.dto';

@ApiTags('grades')
@ApiBearerAuth()
@Controller({ path: 'exam-setup', version: '1' })
export class ExamSetupController {
  constructor(private readonly service: ExamSetupService) {}

  @Get()
  @RequirePermissions(Permission.GRADE_MANAGE)
  @ApiQuery({ name: 'campusId', required: true })
  @ApiOperation({ summary: "A campus's grades and the exams each one has" })
  list(@Query('campusId', ParseUUIDPipe) campusId: string) {
    return this.service.list(campusId);
  }

  @Put()
  @RequirePermissions(Permission.GRADE_MANAGE)
  @ApiOperation({ summary: 'Turn exams on or off per grade and set the mark each is out of' })
  save(@Body() dto: SaveExamSetupDto) {
    return this.service.save(dto);
  }
}
