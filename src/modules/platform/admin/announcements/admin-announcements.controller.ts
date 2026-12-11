import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { CurrentPlatformAdmin } from '../../../../common/decorators/current-platform-admin.decorator';
import { RequirePlatformPermission } from '../../../../common/decorators/require-platform-permission.decorator';
import { PlatformJwtAuthGuard } from '../../../../common/guards/platform-jwt-auth.guard';
import { PlatformPermissionsGuard } from '../../../../common/guards/platform-permissions.guard';
import type { PlatformAdminActor } from '../platform-admin.types';
import {
  AnnouncementListQueryDto,
  CreateAnnouncementDto,
  PublishAnnouncementDto,
  UpdateAnnouncementDto,
} from '../dto/admin.dto';
import { AdminAnnouncementsService } from './admin-announcements.service';

@Controller('admin/announcements')
@UseGuards(PlatformJwtAuthGuard, PlatformPermissionsGuard)
export class AdminAnnouncementsController {
  constructor(private readonly announcements: AdminAnnouncementsService) {}

  @Get()
  @RequirePlatformPermission('announcements:read')
  findAll(@Query() query: AnnouncementListQueryDto) {
    return this.announcements.findAll(query);
  }

  @Get(':id')
  @RequirePlatformPermission('announcements:read')
  findOne(@Param('id') id: string) {
    return this.announcements.findOne(id);
  }

  @Post()
  @RequirePlatformPermission('announcements:manage')
  create(
    @CurrentPlatformAdmin() actor: PlatformAdminActor,
    @Body() dto: CreateAnnouncementDto,
  ) {
    return this.announcements.create(actor, dto);
  }

  @Patch(':id')
  @RequirePlatformPermission('announcements:manage')
  update(
    @CurrentPlatformAdmin() actor: PlatformAdminActor,
    @Param('id') id: string,
    @Body() dto: UpdateAnnouncementDto,
  ) {
    return this.announcements.update(actor, id, dto);
  }

  @Post(':id/publish')
  @RequirePlatformPermission('announcements:publish')
  publish(
    @CurrentPlatformAdmin() actor: PlatformAdminActor,
    @Param('id') id: string,
    @Body() dto: PublishAnnouncementDto,
  ) {
    return this.announcements.publish(actor, id, dto);
  }

  @Post(':id/archive')
  @RequirePlatformPermission('announcements:publish')
  archive(
    @CurrentPlatformAdmin() actor: PlatformAdminActor,
    @Param('id') id: string,
  ) {
    return this.announcements.archive(actor, id);
  }

  @Delete(':id')
  @RequirePlatformPermission('announcements:manage')
  remove(
    @CurrentPlatformAdmin() actor: PlatformAdminActor,
    @Param('id') id: string,
  ) {
    return this.announcements.remove(actor, id);
  }
}
