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
  InvitePlatformAdminDto,
  PlatformAdminListQueryDto,
  UpdatePlatformAdminDto,
} from '../dto/admin.dto';
import { AdminAdministratorsService } from './admin-administrators.service';

@Controller('admin/administrators')
@UseGuards(PlatformJwtAuthGuard, PlatformPermissionsGuard)
export class AdminAdministratorsController {
  constructor(private readonly administrators: AdminAdministratorsService) {}

  @Get()
  @RequirePlatformPermission('administrators:read')
  findAll(@Query() query: PlatformAdminListQueryDto) {
    return this.administrators.findAll(query);
  }

  @Get('invitations')
  @RequirePlatformPermission('administrators:read')
  listInvitations() {
    return this.administrators.listInvitations();
  }

  @Post('invitations')
  @RequirePlatformPermission('administrators:manage')
  invite(
    @CurrentPlatformAdmin() actor: PlatformAdminActor,
    @Body() dto: InvitePlatformAdminDto,
  ) {
    return this.administrators.invite(actor, dto);
  }

  @Delete('invitations/:id')
  @RequirePlatformPermission('administrators:manage')
  revokeInvitation(
    @CurrentPlatformAdmin() actor: PlatformAdminActor,
    @Param('id') id: string,
  ) {
    return this.administrators.revokeInvitation(actor, id);
  }

  @Patch(':id')
  @RequirePlatformPermission('administrators:manage')
  update(
    @CurrentPlatformAdmin() actor: PlatformAdminActor,
    @Param('id') id: string,
    @Body() dto: UpdatePlatformAdminDto,
  ) {
    return this.administrators.update(actor, id, dto);
  }
}
