import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import * as jwt from 'jsonwebtoken';

@Injectable()
export class JwtAuthGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest();
    const header: string | undefined = request?.headers?.authorization;
    const [type, token] = (header ?? '').split(' ');
    if (type !== 'Bearer' || !token) {
      throw new UnauthorizedException('Missing bearer token');
    }
    try {
      const secret = process.env.JWT_SECRET ?? 'change-me-in-production';
      const payload = jwt.verify(token, secret) as Record<string, unknown>;
      // Platform tokens are a different security boundary and must never open
      // workspace routes, even when both token types share a signing secret.
      if (payload.scope === 'platform') {
        throw new UnauthorizedException('This token is not valid for the workspace API');
      }
      if (typeof payload.organisationId !== 'string' || !payload.organisationId) {
        throw new UnauthorizedException('This token is not linked to a workspace');
      }
      request.user = payload;
      request.organisationId = payload.organisationId;
    } catch (error) {
      if (error instanceof UnauthorizedException) throw error;
      throw new UnauthorizedException('Invalid or expired token');
    }
    return true;
  }
}
