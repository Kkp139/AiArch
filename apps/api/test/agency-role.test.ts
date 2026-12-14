import { describe, expect, it } from 'vitest';
import { UserRole, isClientViewerLikeRole } from '../src/lib/enums';
import {
  canUserReadAnnouncement,
  getAudiencesForRole,
  normalizeAnnouncementAudiences,
} from '../src/modules/announcements/announcements.service';
import { canRoleAccessProject } from '../src/modules/projects/projects.service';
import { canRoleViewPayments } from '../src/modules/payments/payments.service';
import { canRoleAccessVerification } from '../src/modules/verification/verification.service';
import { validateTargetStatusTransition } from '../src/modules/targets/targets.service';

describe('AGENCY Role Backend Permissions & Announcements Isolation', () => {
  it('treats AGENCY identically to CLIENT_VIEWER in role helpers and RBAC service guards', () => {
    expect(isClientViewerLikeRole(UserRole.AGENCY)).toBe(true);
    expect(isClientViewerLikeRole(UserRole.CLIENT_VIEWER)).toBe(true);
    expect(isClientViewerLikeRole(UserRole.CLIENT_LEADER)).toBe(false);

    // Projects: assigned active projects only, read-only (canEdit: false)
    expect(canRoleAccessProject('AGENCY', 'ACTIVE', true)).toEqual({ canView: true, canEdit: false });
    expect(canRoleAccessProject('AGENCY', 'ACTIVE', false)).toEqual({ canView: false, canEdit: false });
    expect(canRoleAccessProject('AGENCY', 'INACTIVE', true)).toEqual({ canView: true, canEdit: false });
    expect(canRoleAccessProject('AGENCY', 'INACTIVE', false)).toEqual({ canView: false, canEdit: false });

    // Payments: requires projectPricingVisible=true (same as CLIENT_VIEWER)
    expect(canRoleViewPayments('AGENCY', false)).toBe(false);
    expect(canRoleViewPayments('AGENCY', true)).toBe(true);

    // Verification: blocked (same as CLIENT_VIEWER)
    expect(canRoleAccessVerification('AGENCY')).toBe(false);

    // Targets: status transitions blocked (same as CLIENT_VIEWER)
    expect(validateTargetStatusTransition(UserRole.AGENCY, 'PENDING', 'COMPLETED').allowed).toBe(false);
  });

  it('isolates AGENCIES vs CLIENT_VIEWERS announcements while ALL reaches both', () => {
    expect(getAudiencesForRole(UserRole.AGENCY)).toEqual(['ALL', 'AGENCIES']);
    expect(getAudiencesForRole(UserRole.CLIENT_VIEWER)).toEqual(['ALL', 'CLIENT_VIEWERS']);

    // AGENCIES-only announcement -> AGENCY reads, CLIENT_VIEWER cannot
    expect(canUserReadAnnouncement(UserRole.AGENCY, 'AGENCIES', ['AGENCIES'])).toBe(true);
    expect(canUserReadAnnouncement(UserRole.CLIENT_VIEWER, 'AGENCIES', ['AGENCIES'])).toBe(false);

    // CLIENT_VIEWERS-only announcement -> CLIENT_VIEWER reads, AGENCY cannot
    expect(canUserReadAnnouncement(UserRole.CLIENT_VIEWER, 'CLIENT_VIEWERS', ['CLIENT_VIEWERS'])).toBe(true);
    expect(canUserReadAnnouncement(UserRole.AGENCY, 'CLIENT_VIEWERS', ['CLIENT_VIEWERS'])).toBe(false);

    // ALL announcement -> both read
    expect(canUserReadAnnouncement(UserRole.AGENCY, 'ALL', ['ALL'])).toBe(true);
    expect(canUserReadAnnouncement(UserRole.CLIENT_VIEWER, 'ALL', ['ALL'])).toBe(true);

    // Selecting all 4 individual audiences normalizes to ALL
    const allFour = normalizeAnnouncementAudiences(undefined, [
      'STAFF',
      'CLIENT_LEADERS',
      'CLIENT_VIEWERS',
      'AGENCIES',
    ]);
    expect(allFour.list).toEqual(['ALL']);
    expect(allFour.primary).toBe('ALL');

    // Selecting only AGENCIES keeps AGENCIES in list and uses safe primary enum fallback
    const agencyOnly = normalizeAnnouncementAudiences(undefined, ['AGENCIES']);
    expect(agencyOnly.list).toEqual(['AGENCIES']);
  });
});
