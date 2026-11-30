import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiQuery, ApiTags } from '@nestjs/swagger';
import { Permission } from '@school/domain';
import {
  RequireAnyPermission,
  RequirePermissions,
} from '../../auth/decorators/require-permissions.decorator';
import { SectionService } from './section.service';
import { CreateSectionDto, UpdateSectionDto } from './section.dto';
import { TeacherScopeService } from '../../teacher-portal/scope/teacher-scope.service';

@ApiTags('sections')
@ApiBearerAuth()
@Controller({ path: 'sections', version: '1' })
export class SectionController {
  constructor(
    private readonly service: SectionService,
    private readonly teacherScope: TeacherScopeService,
  ) {}

  @Post()
  @RequirePermissions(Permission.SECTION_MANAGE)
  create(@Body() dto: CreateSectionDto) {
    return this.service.create(dto);
  }

  @Get()
  // Readable by structure managers AND attendance markers (teachers picking a class roster).
  @RequireAnyPermission(Permission.SECTION_MANAGE, Permission.ATTENDANCE_CREATE)
  @ApiQuery({ name: 'gradeId', required: false })
  async list(@Query('gradeId') gradeId?: string) {
    const sections = await this.service.list(gradeId);
    // Teachers see only their own classes (M-8).
    const allowed = await this.teacherScope.allowedSectionIds();
    return allowed ? sections.filter((s) => allowed.includes(s.id)) : sections;
  }

  @Get(':id')
  @RequireAnyPermission(Permission.SECTION_MANAGE, Permission.ATTENDANCE_CREATE)
  async get(@Param('id') id: string) {
    const section = await this.service.get(id);
    await this.teacherScope.assertSection(section.id, 'read');
    return section;
  }

  @Patch(':id')
  @RequirePermissions(Permission.SECTION_MANAGE)
  update(@Param('id') id: string, @Body() dto: UpdateSectionDto) {
    return this.service.update(id, dto);
  }

  @Delete(':id')
  @HttpCode(204)
  @RequirePermissions(Permission.SECTION_MANAGE)
  remove(@Param('id') id: string) {
    return this.service.remove(id);
  }
}
