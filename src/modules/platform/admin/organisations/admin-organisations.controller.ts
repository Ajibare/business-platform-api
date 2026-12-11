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
import {
  OrganisationListQueryDto,
  UpdateOrganisationStatusDto,
} from '../dto/admin.dto';
import { AdminOrganisationsService } from './admin-organisations.service';

@Controller('admin/organisations')
@UseGuards(PlatformJwtAuthGuard, PlatformPermissionsGuard)
export class AdminOrganisationsController {
  constructor(private readonly organisations: AdminOrganisationsService) {}

  @Get()
  @RequirePlatformPermission('customers:read')
  findAll(@Query() query: OrganisationListQueryDto) {
    return this.organisations.findAll(query);
  }

  @Get(':id')
  @RequirePlatformPermission('customers:read')
  findOne(@Param('id') id: string) {
    return this.organisations.findOne(id);
  }

  @Patch(':id/status')
  @RequirePlatformPermission('customers:manage')
  setStatus(
    @CurrentPlatformAdmin() actor: PlatformAdminActor,
    @Param('id') id: string,
    @Body() dto: UpdateOrganisationStatusDto,
  ) {
    return this.organisations.setStatus(actor, id, dto);
  }
}
