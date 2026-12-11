import { Controller, Get, UseGuards } from '@nestjs/common';
import { RequirePlatformPermission } from '../../../../common/decorators/require-platform-permission.decorator';
import { PlatformJwtAuthGuard } from '../../../../common/guards/platform-jwt-auth.guard';
import { PlatformPermissionsGuard } from '../../../../common/guards/platform-permissions.guard';
import { AdminDashboardService } from './admin-dashboard.service';

@Controller('admin')
@UseGuards(PlatformJwtAuthGuard, PlatformPermissionsGuard)
export class AdminDashboardController {
  constructor(private readonly dashboard: AdminDashboardService) {}

  @Get('dashboard')
  @RequirePlatformPermission('platform:dashboard:read')
  getDashboard() {
    return this.dashboard.getDashboard();
  }

  @Get('analytics/overview')
  @RequirePlatformPermission('analytics:read')
  getAnalytics() {
    return this.dashboard.getAnalytics();
  }
}
