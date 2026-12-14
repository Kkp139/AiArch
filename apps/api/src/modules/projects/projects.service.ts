export type ProjectLifecycleStatus = 'ACTIVE' | 'INACTIVE';

export function validateProjectStatusTransition(
  currentStatus: ProjectLifecycleStatus,
  targetStatus: ProjectLifecycleStatus
): boolean {
  if (currentStatus === targetStatus) {
    return true;
  }
  // No deletion option; projects only transition between ACTIVE and INACTIVE
  return (currentStatus === 'ACTIVE' && targetStatus === 'INACTIVE') ||
         (currentStatus === 'INACTIVE' && targetStatus === 'ACTIVE');
}

export function canRoleAccessProject(
  role: 'ADMIN' | 'STAFF' | 'CLIENT_LEADER' | 'CLIENT_VIEWER' | 'AGENCY',
  projectStatus: ProjectLifecycleStatus,
  isAssigned: boolean = true,
  assignedProjectCount?: number
): { canView: boolean; canEdit: boolean } {
  // Admin retains full access to all projects (active + inactive)
  if (role === 'ADMIN') {
    return { canView: true, canEdit: true };
  }

  // STAFF with 0 assigned projects has access to All Projects
  const effectiveAssigned = role === 'STAFF' && assignedProjectCount === 0 ? true : isAssigned;

  // Inactive (Completed) project rules: read-only view for assigned users (and unassigned STAFF)
  if (projectStatus === 'INACTIVE') {
    return { canView: effectiveAssigned, canEdit: false };
  }

  // Active project rules:
  if (role === 'STAFF') {
    return { canView: effectiveAssigned, canEdit: effectiveAssigned };
  }

  // Clients must be explicitly assigned to the active project
  if (role === 'CLIENT_LEADER') {
    return { canView: isAssigned, canEdit: isAssigned };
  }

  if (role === 'CLIENT_VIEWER' || role === 'AGENCY') {
    return { canView: isAssigned, canEdit: false };
  }

  return { canView: false, canEdit: false };
}
