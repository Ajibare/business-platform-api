# Multi-Tenancy

## Tenant resolution

The tenant context is resolved from the authenticated membership, not from client-supplied tenant identifiers.

## Isolation

All services and queries include tenant scope. Foreign keys prevent cross-tenant associations.

## Organisation status

`Organization.status` gates the tenant as a whole. Only `ACTIVE` organisations can
sign in or call workspace routes:

- `auth.service.ts` refuses sign-in with `ORGANISATION_SUSPENDED` and excludes
  non-active memberships from session resolution.
- `RolesGuard`, `branch-access.service.ts` and session refresh re-check the
  organisation status on every request, so an existing token stops working as
  soon as the workspace is suspended.
- Changing the status from the platform console revokes every live workspace
  session for that organisation and writes a `PlatformAuditLog` entry.

## Platform boundary

Platform administrators sit outside the tenant model. Their tokens carry
`scope: 'platform'` and no `organisationId`; the workspace guard rejects them and
the platform guard rejects workspace tokens. Platform queries may inspect
tenants, but every customer-facing query remains scoped by the token's
`organisationId`.

## Tests

Authentication, permissions, product isolation and organization isolation tests are required for backend coverage.
