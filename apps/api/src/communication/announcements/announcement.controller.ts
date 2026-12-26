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
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Permission } from '@school/domain';
import { RequirePermissions } from '../../auth/decorators/require-permissions.decorator';
import { AnnouncementService } from './announcement.service';
import { CreateAnnouncementDto } from './announcement.dto';

@ApiTags('announcements')
@ApiBearerAuth()
@Controller({ path: 'announcements', version: '1' })
export class AnnouncementController {
  constructor(private readonly service: AnnouncementService) {}

  @Post()
  @RequirePermissions(Permission.ANNOUNCEMENT_MANAGE)
  @ApiOperation({
    summary:
      'Write an announcement: send it now (fans out as notifications), later, or keep a draft',
  })
  create(@Body() dto: CreateAnnouncementDto) {
    return this.service.create(dto);
  }

  @Get()
  @RequirePermissions(Permission.ANNOUNCEMENT_READ)
  list() {
    return this.service.list();
  }

  @Put(':id')
  @RequirePermissions(Permission.ANNOUNCEMENT_MANAGE)
  @ApiOperation({ summary: 'Change a draft or a planned announcement (a sent one never changes)' })
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: CreateAnnouncementDto) {
    return this.service.update(id, dto);
  }

  @Post(':id/send')
  @HttpCode(200)
  @RequirePermissions(Permission.ANNOUNCEMENT_MANAGE)
  @ApiOperation({ summary: 'Send a draft or a planned announcement now' })
  send(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.sendNow(id);
  }

  @Post(':id/withdraw')
  @HttpCode(200)
  @RequirePermissions(Permission.ANNOUNCEMENT_MANAGE)
  @ApiOperation({ summary: "Withdraw a sent announcement: it leaves every reader's messages" })
  withdraw(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.withdraw(id);
  }

  @Delete(':id')
  @HttpCode(204)
  @RequirePermissions(Permission.ANNOUNCEMENT_MANAGE)
  @ApiOperation({ summary: 'Delete a draft or a planned announcement' })
  async remove(@Param('id', ParseUUIDPipe) id: string) {
    await this.service.remove(id);
  }
}
