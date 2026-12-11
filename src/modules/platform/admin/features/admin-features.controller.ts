import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { CurrentPlatformAdmin } from '../../../../common/decorators/current-platform-admin.decorator';
import { RequirePlatformPermission } from '../../../../common/decorators/require-platform-permission.decorator';
import { PlatformJwtAuthGuard } from '../../../../common/guards/platform-jwt-auth.guard';
import { PlatformPermissionsGuard } from '../../../../common/guards/platform-permissions.guard';
import type { PlatformAdminActor } from '../platform-admin.types';
import { CreateFeatureDto, UpdateFeatureDto } from '../dto/admin.dto';
import { AdminFeaturesService } from './admin-features.service';

@Controller('admin/features')
@UseGuards(PlatformJwtAuthGuard, PlatformPermissionsGuard)
export class AdminFeaturesController {
  constructor(private readonly features: AdminFeaturesService) {}

  @Get()
  @RequirePlatformPermission('features:read')
  findAll() {
    return this.features.findAll();
  }

  @Post()
  @RequirePlatformPermission('features:manage')
  create(
    @CurrentPlatformAdmin() actor: PlatformAdminActor,
    @Body() dto: CreateFeatureDto,
  ) {
    return this.features.create(actor, dto);
  }

  @Patch(':id')
  @RequirePlatformPermission('features:manage')
  update(
    @CurrentPlatformAdmin() actor: PlatformAdminActor,
    @Param('id') id: string,
    @Body() dto: UpdateFeatureDto,
  ) {
    return this.features.update(actor, id, dto);
  }

  @Delete(':id')
  @RequirePlatformPermission('features:manage')
  remove(
    @CurrentPlatformAdmin() actor: PlatformAdminActor,
    @Param('id') id: string,
  ) {
    return this.features.remove(actor, id);
  }
}
