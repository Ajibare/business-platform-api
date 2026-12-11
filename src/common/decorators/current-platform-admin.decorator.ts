import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import type { PlatformAdminActor } from '../../modules/platform/admin/platform-admin.types';

export const CurrentPlatformAdmin = createParamDecorator(
  (_data: unknown, context: ExecutionContext): PlatformAdminActor => {
    const request = context.switchToHttp().getRequest();
    return request.platformAdmin as PlatformAdminActor;
  },
);
