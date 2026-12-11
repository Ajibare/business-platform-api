import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { RequirePlatformPermission } from '../../../../common/decorators/require-platform-permission.decorator';
import { PlatformJwtAuthGuard } from '../../../../common/guards/platform-jwt-auth.guard';
import { PlatformPermissionsGuard } from '../../../../common/guards/platform-permissions.guard';
import { PlatformAuditQueryDto } from '../dto/admin.dto';
import { PlatformAuditService } from '../platform-audit.service';

@Controller('admin/audit')
@UseGuards(PlatformJwtAuthGuard, PlatformPermissionsGuard)
export class AdminAuditController {
  constructor(private readonly audit: PlatformAuditService) {}

  @Get()
  @RequirePlatformPermission('audit:read')
  findAll(@Query() query: PlatformAuditQueryDto) {
    return this.audit.findAll(query);
  }
}
