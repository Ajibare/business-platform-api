import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common';
import { CurrentPlatformAdmin } from '../../../../common/decorators/current-platform-admin.decorator';
import { RequirePlatformPermission } from '../../../../common/decorators/require-platform-permission.decorator';
import { PlatformJwtAuthGuard } from '../../../../common/guards/platform-jwt-auth.guard';
import { PlatformPermissionsGuard } from '../../../../common/guards/platform-permissions.guard';
import type { PlatformAdminActor } from '../platform-admin.types';
import {
  CreatePlanDto,
  SetPlanFeaturesDto,
  UpdatePlanDto,
} from '../dto/admin.dto';
import { AdminPlansService } from './admin-plans.service';

@Controller('admin/plans')
@UseGuards(PlatformJwtAuthGuard, PlatformPermissionsGuard)
export class AdminPlansController {
  constructor(private readonly plans: AdminPlansService) {}

  @Get()
  @RequirePlatformPermission('plans:read')
  findAll() {
    return this.plans.findAll();
  }

  @Get(':id')
  @RequirePlatformPermission('plans:read')
  findOne(@Param('id') id: string) {
    return this.plans.findOne(id);
  }

  @Post()
  @RequirePlatformPermission('plans:manage')
  create(
    @CurrentPlatformAdmin() actor: PlatformAdminActor,
    @Body() dto: CreatePlanDto,
  ) {
    return this.plans.create(actor, dto);
  }

  @Patch(':id')
  @RequirePlatformPermission('plans:manage')
  update(
    @CurrentPlatformAdmin() actor: PlatformAdminActor,
    @Param('id') id: string,
    @Body() dto: UpdatePlanDto,
  ) {
    return this.plans.update(actor, id, dto);
  }

  @Delete(':id')
  @RequirePlatformPermission('plans:delete')
  remove(
    @CurrentPlatformAdmin() actor: PlatformAdminActor,
    @Param('id') id: string,
  ) {
    return this.plans.remove(actor, id);
  }

  @Put(':id/features')
  @RequirePlatformPermission('plans:manage')
  setFeatures(
    @CurrentPlatformAdmin() actor: PlatformAdminActor,
    @Param('id') id: string,
    @Body() dto: SetPlanFeaturesDto,
  ) {
    return this.plans.setFeatures(actor, id, dto);
  }
}
