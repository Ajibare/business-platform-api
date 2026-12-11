import { PlatformRole } from '@prisma/client';

export type PlatformPermissionGroup =
  | 'Overview'
  | 'Customers'
  | 'Billing'
  | 'Support'
  | 'Communications'
  | 'Intelligence'
  | 'Administration';

export interface PlatformPermissionDefinition {
  key: string;
  group: PlatformPermissionGroup;
  label: string;
  description: string;
}

export const PLATFORM_PERMISSION_CATALOGUE: readonly PlatformPermissionDefinition[] = [
  {
    key: 'platform:dashboard:read',
    group: 'Overview',
    label: 'View dashboard',
    description: 'See platform totals, recent activity and operational alerts.',
  },
  {
    key: 'customers:read',
    group: 'Customers',
    label: 'View organisations',
    description: 'See customer organisations, their plan and their usage.',
  },
  {
    key: 'customers:manage',
    group: 'Customers',
    label: 'Manage organisations',
    description: 'Suspend, restore and update customer organisations.',
  },
  {
    key: 'users:read',
    group: 'Customers',
    label: 'View users',
    description: 'See user accounts across every organisation.',
  },
  {
    key: 'users:manage',
    group: 'Customers',
    label: 'Manage users',
    description: 'Suspend, deactivate and restore user accounts.',
  },
  {
    key: 'subscriptions:read',
    group: 'Billing',
    label: 'View subscriptions',
    description: 'See subscription records and their billing periods.',
  },
  {
    key: 'subscriptions:manage',
    group: 'Billing',
    label: 'Manage subscriptions',
    description: 'Create, update, pause and cancel subscription records.',
  },
  {
    key: 'plans:read',
    group: 'Billing',
    label: 'View plans',
    description: 'See plans and their feature entitlements.',
  },
  {
    key: 'plans:manage',
    group: 'Billing',
    label: 'Manage plans',
    description: 'Create and edit plans and replace their entitlements.',
  },
  {
    key: 'plans:delete',
    group: 'Billing',
    label: 'Delete plans',
    description: 'Permanently delete plans that have no subscriptions.',
  },
  {
    key: 'features:read',
    group: 'Billing',
    label: 'View features',
    description: 'See the feature catalogue and organisation overrides.',
  },
  {
    key: 'features:manage',
    group: 'Billing',
    label: 'Manage features',
    description: 'Create features and grant or deny them per organisation.',
  },
  {
    key: 'support:read',
    group: 'Support',
    label: 'View support tickets',
    description: 'Read tickets, customer messages and internal notes.',
  },
  {
    key: 'support:manage',
    group: 'Support',
    label: 'Manage support tickets',
    description: 'Assign, reply to, update and close support tickets.',
  },
  {
    key: 'announcements:read',
    group: 'Communications',
    label: 'View announcements',
    description: 'Read drafts and published customer announcements.',
  },
  {
    key: 'announcements:manage',
    group: 'Communications',
    label: 'Manage announcements',
    description: 'Draft, edit, target and archive announcements.',
  },
  {
    key: 'announcements:publish',
    group: 'Communications',
    label: 'Publish announcements',
    description: 'Publish an announcement to customer workspaces.',
  },
  {
    key: 'analytics:read',
    group: 'Intelligence',
    label: 'View analytics',
    description: 'See platform growth, subscription and activity analytics.',
  },
  {
    key: 'audit:read',
    group: 'Intelligence',
    label: 'View platform audit',
    description: 'Read the immutable record of platform-admin actions.',
  },
  {
    key: 'administrators:read',
    group: 'Administration',
    label: 'View administrators',
    description: 'See platform administrators and pending invitations.',
  },
  {
    key: 'administrators:manage',
    group: 'Administration',
    label: 'Manage administrators',
    description: 'Invite, suspend and change the role of platform administrators.',
  },
];

export type PlatformPermissionKey =
  (typeof PLATFORM_PERMISSION_CATALOGUE)[number]['key'];

export const PLATFORM_PERMISSION_KEYS: readonly PlatformPermissionKey[] =
  PLATFORM_PERMISSION_CATALOGUE.map((entry) => entry.key as PlatformPermissionKey);

const READ_ONLY: readonly PlatformPermissionKey[] = [
  'platform:dashboard:read',
  'customers:read',
  'users:read',
  'subscriptions:read',
  'plans:read',
  'features:read',
  'support:read',
  'announcements:read',
  'analytics:read',
  'audit:read',
  'administrators:read',
];

export const PLATFORM_ROLE_PERMISSIONS: Record<
  PlatformRole,
  readonly PlatformPermissionKey[]
> = {
  SUPER_ADMIN: PLATFORM_PERMISSION_KEYS,
  PLATFORM_ADMIN: PLATFORM_PERMISSION_KEYS.filter(
    (key) => key !== 'administrators:manage' && key !== 'plans:delete',
  ),
  SUPPORT_ADMIN: [
    'platform:dashboard:read',
    'customers:read',
    'users:read',
    'users:manage',
    'subscriptions:read',
    'plans:read',
    'features:read',
    'support:read',
    'support:manage',
    'announcements:read',
    'analytics:read',
  ],
  BILLING_ADMIN: [
    'platform:dashboard:read',
    'customers:read',
    'subscriptions:read',
    'subscriptions:manage',
    'plans:read',
    'plans:manage',
    'features:read',
    'features:manage',
    'analytics:read',
    'audit:read',
  ],
  READ_ONLY_ADMIN: READ_ONLY,
};

export const PLATFORM_ROLE_LABELS: Record<PlatformRole, string> = {
  SUPER_ADMIN: 'Super administrator',
  PLATFORM_ADMIN: 'Platform administrator',
  SUPPORT_ADMIN: 'Support administrator',
  BILLING_ADMIN: 'Billing administrator',
  READ_ONLY_ADMIN: 'Read-only administrator',
};

export function platformPermissionsFor(role: PlatformRole): Set<PlatformPermissionKey> {
  return new Set(PLATFORM_ROLE_PERMISSIONS[role]);
}

export function isPlatformPermissionKey(
  value: string,
): value is PlatformPermissionKey {
  return PLATFORM_PERMISSION_KEYS.includes(value as PlatformPermissionKey);
}
