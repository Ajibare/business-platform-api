import { ForbiddenException } from '@nestjs/common';
import {
  PLATFORM_REFRESH_COOKIE_NAME,
  PLATFORM_REFRESH_COOKIE_PATH,
} from './platform-auth.constants';
import type { CookieResponse } from '../../auth/auth-context';

export interface PlatformAuthRequestLike {
  headers?: Record<string, string | string[] | undefined>;
  ip?: string;
  socket?: { remoteAddress?: string | null };
}

function headerValue(
  request: PlatformAuthRequestLike,
  name: string,
): string | undefined {
  const raw = request.headers?.[name];
  return Array.isArray(raw) ? raw[0] : raw;
}

export function readPlatformRefreshCookie(
  request: PlatformAuthRequestLike,
): string | null {
  const cookieHeader = headerValue(request, 'cookie');
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(';')) {
    const [name, ...rest] = part.trim().split('=');
    if (name === PLATFORM_REFRESH_COOKIE_NAME) {
      return decodeURIComponent(rest.join('='));
    }
  }
  return null;
}

export function platformAllowedOrigins(): string[] {
  const configured = [
    process.env.APP_ADMIN_URL,
    process.env.CORS_ALLOWED_ORIGINS,
    process.env.CORS_ORIGINS,
  ]
    .flatMap((value) => (value ?? '').split(','))
    .map((origin) => origin.trim().replace(/\/$/, ''))
    .filter(Boolean);
  return [...new Set(configured)];
}

export function assertPlatformOrigin(request: PlatformAuthRequestLike): void {
  const origin = headerValue(request, 'origin');
  if (!origin) return;
  const normalised = origin.trim().replace(/\/$/, '');
  if (platformAllowedOrigins().includes(normalised)) return;
  throw new ForbiddenException({
    code: 'UNTRUSTED_ORIGIN',
    message: 'This request did not come from a trusted platform origin.',
  });
}

function platformCookieOptions(expiresAt?: Date) {
  const sameSite =
    process.env.AUTH_COOKIE_SAME_SITE?.toLowerCase() === 'none' ? 'none' : 'lax';
  return {
    httpOnly: true,
    sameSite: sameSite as 'lax' | 'none',
    secure:
      process.env.AUTH_COOKIE_SECURE === 'true' ||
      process.env.NODE_ENV === 'production' ||
      sameSite === 'none',
    path: PLATFORM_REFRESH_COOKIE_PATH,
    ...(process.env.AUTH_COOKIE_DOMAIN
      ? { domain: process.env.AUTH_COOKIE_DOMAIN }
      : {}),
    ...(expiresAt ? { expires: expiresAt } : {}),
  };
}

export function attachPlatformRefreshCookie(
  res: CookieResponse,
  refreshToken: string,
  expiresAt: Date,
): void {
  res.cookie(
    PLATFORM_REFRESH_COOKIE_NAME,
    refreshToken,
    platformCookieOptions(expiresAt),
  );
}

export function clearPlatformRefreshCookie(res: CookieResponse): void {
  res.clearCookie(PLATFORM_REFRESH_COOKIE_NAME, platformCookieOptions());
}
