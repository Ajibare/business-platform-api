import { SetMetadata } from '@nestjs/common';
import type { PlatformPermissionKey } from '../../modules/platform/admin/platform-permission-catalogue';

export const PLATFORM_PERMISSIONS_KEY = 'platform_permissions';

export const RequirePlatformPermission = (
  ...permissions: PlatformPermissionKey[]
) => SetMetadata(PLATFORM_PERMISSIONS_KEY, permissions);
