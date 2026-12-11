import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Query,
  UseGuards,
} from '@nestjs/common';
import { CurrentPlatformAdmin } from '../../../../common/decorators/current-platform-admin.decorator';
import { RequirePlatformPermission } from '../../../../common/decorators/require-platform-permission.decorator';
import { PlatformJwtAuthGuard } from '../../../../common/guards/platform-jwt-auth.guard';
import { PlatformPermissionsGuard } from '../../../../common/guards/platform-permissions.guard';
import type { PlatformAdminActor } from '../platform-admin.types';
import { UpdateUserStatusDto, UserListQueryDto } from '../dto/admin.dto';
import { AdminUsersService } from './admin-users.service';

@Controller('admin/users')
@UseGuards(PlatformJwtAuthGuard, PlatformPermissionsGuard)
export class AdminUsersController {
  constructor(private readonly users: AdminUsersService) {}

  @Get()
  @RequirePlatformPermission('users:read')
  findAll(@Query() query: UserListQueryDto) {
    return this.users.findAll(query);
  }

  @Get(':id')
  @RequirePlatformPermission('users:read')
  findOne(@Param('id') id: string) {
    return this.users.findOne(id);
  }

  @Patch(':id/status')
  @RequirePlatformPermission('users:manage')
  setStatus(
    @CurrentPlatformAdmin() actor: PlatformAdminActor,
    @Param('id') id: string,
    @Body() dto: UpdateUserStatusDto,
  ) {
    return this.users.setStatus(actor, id, dto);
  }
}
