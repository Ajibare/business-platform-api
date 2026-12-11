import { Module } from '@nestjs/common';
import { PlatformJwtAuthGuard } from '../../../common/guards/platform-jwt-auth.guard';
import { PlatformPermissionsGuard } from '../../../common/guards/platform-permissions.guard';
import { AuthModule } from '../auth/auth.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { AdminAdministratorsController } from './administrators/admin-administrators.controller';
import { AdminAdministratorsService } from './administrators/admin-administrators.service';
import { AdminAnnouncementsController } from './announcements/admin-announcements.controller';
import { AdminAnnouncementsService } from './announcements/admin-announcements.service';
import { AdminAuditController } from './audit/admin-audit.controller';
import { PlatformAuthController } from './auth/platform-auth.controller';
import { PlatformAuthService } from './auth/platform-auth.service';
import { AdminDashboardController } from './dashboard/admin-dashboard.controller';
import { AdminDashboardService } from './dashboard/admin-dashboard.service';
import { AdminFeaturesController } from './features/admin-features.controller';
import { AdminFeaturesService } from './features/admin-features.service';
import { AdminOrganisationsController } from './organisations/admin-organisations.controller';
import { AdminOrganisationsService } from './organisations/admin-organisations.service';
import { AdminPlansController } from './plans/admin-plans.controller';
import { AdminPlansService } from './plans/admin-plans.service';
import { PlatformAuditService } from './platform-audit.service';
import {
  AdminOrganisationFeaturesController,
  AdminSubscriptionsController,
} from './subscriptions/admin-subscriptions.controller';
import { AdminSubscriptionsService } from './subscriptions/admin-subscriptions.service';
import { AdminSupportController } from './support/admin-support.controller';
import { AdminSupportService } from './support/admin-support.service';
import { AdminUsersController } from './users/admin-users.controller';
import { AdminUsersService } from './users/admin-users.service';

@Module({
  imports: [AuthModule, NotificationsModule],
  controllers: [
    PlatformAuthController,
    AdminDashboardController,
    AdminOrganisationsController,
    AdminUsersController,
    AdminPlansController,
    AdminFeaturesController,
    AdminSubscriptionsController,
    AdminOrganisationFeaturesController,
    AdminSupportController,
    AdminAnnouncementsController,
    AdminAuditController,
    AdminAdministratorsController,
  ],
  providers: [
    PlatformJwtAuthGuard,
    PlatformPermissionsGuard,
    PlatformAuthService,
    PlatformAuditService,
    AdminDashboardService,
    AdminOrganisationsService,
    AdminUsersService,
    AdminPlansService,
    AdminFeaturesService,
    AdminSubscriptionsService,
    AdminSupportService,
    AdminAnnouncementsService,
    AdminAdministratorsService,
  ],
  exports: [PlatformAuditService],
})
export class AdminModule {}
