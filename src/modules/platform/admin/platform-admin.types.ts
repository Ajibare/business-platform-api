import type { PlatformAdminStatus, PlatformRole } from '@prisma/client';
import type { PlatformPermissionKey } from './platform-permission-catalogue';

export interface PlatformTokenPayload {
  sub: string;
  email: string | null;
  scope: 'platform';
  platformRole: PlatformRole;
  sid: string;
}

export interface PlatformAdminActor {
  id: string;
  userId: string;
  email: string | null;
  name: string | null;
  role: PlatformRole;
  status: PlatformAdminStatus;
  permissions: Set<PlatformPermissionKey>;
}

export interface PlatformRequestLike {
  headers?: Record<string, string | string[] | undefined>;
  ip?: string;
  socket?: { remoteAddress?: string | null };
  platform?: PlatformTokenPayload;
  platformAdmin?: PlatformAdminActor;
  user?: PlatformTokenPayload;
}
