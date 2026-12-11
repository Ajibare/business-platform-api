export const PLATFORM_ACCESS_TOKEN_TTL_SECONDS = Number(
  process.env.AUTH_ADMIN_ACCESS_TOKEN_TTL_SECONDS ?? 10 * 60,
);

export const PLATFORM_REFRESH_TOKEN_HOURS = Number(
  process.env.AUTH_ADMIN_REFRESH_TOKEN_HOURS ?? 8,
);

export const PLATFORM_REFRESH_TOKEN_TTL_MS =
  PLATFORM_REFRESH_TOKEN_HOURS * 60 * 60 * 1000;

export const PLATFORM_REFRESH_COOKIE_NAME = 'psi_admin_refresh';
export const PLATFORM_REFRESH_COOKIE_PATH = '/api/v1/admin/auth';

export const PLATFORM_OTP_TTL_MINUTES = Number(
  process.env.AUTH_ADMIN_OTP_TTL_MINUTES ?? 10,
);
export const PLATFORM_OTP_MAX_ATTEMPTS = Number(
  process.env.AUTH_ADMIN_OTP_MAX_ATTEMPTS ?? 5,
);
export const PLATFORM_OTP_RESEND_COOLDOWN_SECONDS = Number(
  process.env.AUTH_ADMIN_OTP_RESEND_COOLDOWN_SECONDS ?? 60,
);
export const PLATFORM_OTP_MAX_RESENDS = Number(
  process.env.AUTH_ADMIN_OTP_MAX_RESENDS ?? 5,
);

export const PLATFORM_INVITATION_TTL_DAYS = Number(
  process.env.AUTH_ADMIN_INVITATION_TTL_DAYS ?? 7,
);
