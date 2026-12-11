import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import * as jwt from 'jsonwebtoken';
import type { PlatformTokenPayload } from '../../modules/platform/admin/platform-admin.types';

export function platformJwtSecret(): string {
  return (
    process.env.PLATFORM_JWT_SECRET ??
    process.env.JWT_SECRET ??
    'change-me-in-production'
  );
}

@Injectable()
export class PlatformJwtAuthGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest();
    const header: string | undefined = request?.headers?.authorization;
    const [type, token] = (header ?? '').split(' ');
    if (type !== 'Bearer' || !token) {
      throw new UnauthorizedException({
        code: 'UNAUTHORIZED',
        message: 'Sign in to the platform console to continue.',
      });
    }

    try {
      const payload = jwt.verify(token, platformJwtSecret()) as Record<string, unknown>;
      if (payload.scope !== 'platform' || typeof payload.sub !== 'string') {
        throw new UnauthorizedException({
          code: 'UNAUTHORIZED',
          message: 'This token is not valid for the platform console.',
        });
      }
      if (typeof payload.sid !== 'string' || typeof payload.platformRole !== 'string') {
        throw new UnauthorizedException({
          code: 'UNAUTHORIZED',
          message: 'This token is not valid for the platform console.',
        });
      }
      const platform = payload as unknown as PlatformTokenPayload;
      request.platform = platform;
      request.user = platform;
      return true;
    } catch (error) {
      if (error instanceof UnauthorizedException) throw error;
      throw new UnauthorizedException({
        code: 'UNAUTHORIZED',
        message: 'Your platform session has expired. Sign in again.',
      });
    }
  }
}
