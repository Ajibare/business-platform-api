import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { CurrentPlatformAdmin } from '../../../../common/decorators/current-platform-admin.decorator';
import { RequirePlatformPermission } from '../../../../common/decorators/require-platform-permission.decorator';
import { PlatformJwtAuthGuard } from '../../../../common/guards/platform-jwt-auth.guard';
import { PlatformPermissionsGuard } from '../../../../common/guards/platform-permissions.guard';
import type { PlatformAdminActor } from '../platform-admin.types';
import {
  CancelSubscriptionDto,
  CreateSubscriptionDto,
  SetOrganisationFeatureDto,
  SubscriptionListQueryDto,
  UpdateSubscriptionDto,
} from '../dto/admin.dto';
import { AdminSubscriptionsService } from './admin-subscriptions.service';

@Controller('admin/subscriptions')
@UseGuards(PlatformJwtAuthGuard, PlatformPermissionsGuard)
export class AdminSubscriptionsController {
  constructor(private readonly subscriptions: AdminSubscriptionsService) {}

  @Get()
  @RequirePlatformPermission('subscriptions:read')
  findAll(@Query() query: SubscriptionListQueryDto) {
    return this.subscriptions.findAll(query);
  }

  @Get(':id')
  @RequirePlatformPermission('subscriptions:read')
  findOne(@Param('id') id: string) {
    return this.subscriptions.findOne(id);
  }

  @Post()
  @RequirePlatformPermission('subscriptions:manage')
  create(
    @CurrentPlatformAdmin() actor: PlatformAdminActor,
    @Body() dto: CreateSubscriptionDto,
  ) {
    return this.subscriptions.create(actor, dto);
  }

  @Patch(':id')
  @RequirePlatformPermission('subscriptions:manage')
  update(
    @CurrentPlatformAdmin() actor: PlatformAdminActor,
    @Param('id') id: string,
    @Body() dto: UpdateSubscriptionDto,
  ) {
    return this.subscriptions.update(actor, id, dto);
  }

  @Post(':id/cancel')
  @RequirePlatformPermission('subscriptions:manage')
  cancel(
    @CurrentPlatformAdmin() actor: PlatformAdminActor,
    @Param('id') id: string,
    @Body() dto: CancelSubscriptionDto,
  ) {
    return this.subscriptions.cancel(actor, id, dto);
  }
}

@Controller('admin/organisations/:organizationId/features')
@UseGuards(PlatformJwtAuthGuard, PlatformPermissionsGuard)
export class AdminOrganisationFeaturesController {
  constructor(private readonly subscriptions: AdminSubscriptionsService) {}

  @Put(':featureId')
  @RequirePlatformPermission('subscriptions:manage')
  setOverride(
    @CurrentPlatformAdmin() actor: PlatformAdminActor,
    @Param('organizationId') organizationId: string,
    @Param('featureId') featureId: string,
    @Body() dto: SetOrganisationFeatureDto,
  ) {
    return this.subscriptions.setOrganisationFeature(
      actor,
      organizationId,
      featureId,
      dto,
    );
  }
}
