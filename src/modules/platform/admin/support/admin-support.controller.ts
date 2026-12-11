import {
  Body,
  Controller,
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
  CreateSupportNoteDto,
  CreateSupportTicketDto,
  SupportTicketListQueryDto,
  UpdateSupportTicketDto,
} from '../dto/admin.dto';
import { AdminSupportService } from './admin-support.service';

@Controller('admin/support-tickets')
@UseGuards(PlatformJwtAuthGuard, PlatformPermissionsGuard)
export class AdminSupportController {
  constructor(private readonly support: AdminSupportService) {}

  @Get()
  @RequirePlatformPermission('support:read')
  findAll(@Query() query: SupportTicketListQueryDto) {
    return this.support.findAll(query);
  }

  @Get(':id')
  @RequirePlatformPermission('support:read')
  findOne(@Param('id') id: string) {
    return this.support.findOne(id);
  }

  @Post()
  @RequirePlatformPermission('support:manage')
  create(
    @CurrentPlatformAdmin() actor: PlatformAdminActor,
    @Body() dto: CreateSupportTicketDto,
  ) {
    return this.support.create(actor, dto);
  }

  @Patch(':id')
  @RequirePlatformPermission('support:manage')
  update(
    @CurrentPlatformAdmin() actor: PlatformAdminActor,
    @Param('id') id: string,
    @Body() dto: UpdateSupportTicketDto,
  ) {
    return this.support.update(actor, id, dto);
  }

  @Post(':id/notes')
  @RequirePlatformPermission('support:manage')
  addNote(
    @CurrentPlatformAdmin() actor: PlatformAdminActor,
    @Param('id') id: string,
    @Body() dto: CreateSupportNoteDto,
  ) {
    return this.support.addNote(actor, id, dto);
  }
}
