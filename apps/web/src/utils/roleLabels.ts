export type AppUserRole = 'ADMIN' | 'STAFF' | 'CLIENT_LEADER' | 'CLIENT_VIEWER' | 'AGENCY';

/**
 * Returns true when the role has read-only Client Viewer permissions
 * (Client Viewer or Agency).
 */
export function isClientViewerLikeRole(role?: string | null): boolean {
  return role === 'CLIENT_VIEWER' || role === 'AGENCY';
}

/**
 * Returns the human-readable display label for a user role.
 */
export function formatUserRoleLabel(role?: string | null): string {
  switch (role) {
    case 'ADMIN':
      return 'Admin';
    case 'STAFF':
      return 'Staff';
    case 'CLIENT_LEADER':
      return 'Client Leader';
    case 'CLIENT_VIEWER':
      return 'Client Viewer';
    case 'AGENCY':
      return 'Agency';
    default:
      return role ? String(role).replace(/_/g, ' ') : '';
  }
}
