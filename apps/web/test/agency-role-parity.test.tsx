// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { formatUserRoleLabel, isClientViewerLikeRole } from '../src/utils/roleLabels';
import { AudienceMultiSelect, formatAudiencesLabel } from '../src/components/shared/AudienceMultiSelect';
import { DesktopDashboardView } from '../src/components/desktop/DesktopDashboardView';
import { MobileDashboard } from '../src/components/mobile/MobileDashboard';
import { DesktopMeetingsView } from '../src/components/desktop/DesktopMeetingsView';
import { MobileMeetingsView } from '../src/components/mobile/MobileMeetingsView';
import { DesktopChatView } from '../src/components/desktop/DesktopChatView';
import { MobileChatView } from '../src/components/mobile/MobileChatView';
import { ProfileSlidebar } from '../src/components/layout/ProfileSlidebar';
import { MobileProfileView } from '../src/components/mobile/MobileProfileView';

describe('AGENCY Role UI Parity & Label Isolation (Desktop + Mobile)', () => {
  it('roleLabels helper distinguishes AGENCY ("Agency") from CLIENT_VIEWER ("Client Viewer") while sharing viewer permissions', () => {
    expect(isClientViewerLikeRole('AGENCY')).toBe(true);
    expect(isClientViewerLikeRole('CLIENT_VIEWER')).toBe(true);
    expect(isClientViewerLikeRole('CLIENT_LEADER')).toBe(false);
    expect(isClientViewerLikeRole('STAFF')).toBe(false);
    expect(isClientViewerLikeRole('ADMIN')).toBe(false);

    expect(formatUserRoleLabel('AGENCY')).toBe('Agency');
    expect(formatUserRoleLabel('CLIENT_VIEWER')).toBe('Client Viewer');
  });

  it('AudienceMultiSelect includes Agencies as a separate audience option alongside Client Viewers', () => {
    const onChange = () => {};
    render(<AudienceMultiSelect selected={['AGENCIES']} onChange={onChange} />);
    expect(screen.getByText('Agencies')).toBeInTheDocument();
    expect(screen.getByText('Client Viewers')).toBeInTheDocument();
    expect(formatAudiencesLabel('AGENCIES', ['AGENCIES'])).toBe('Agencies');
    expect(formatAudiencesLabel('ALL', ['ALL'])).toBe('All Studio & Clients');
  });

  it('Desktop & Mobile Dashboards hide Progress Report & Staff cards for AGENCY identically to CLIENT_VIEWER', () => {
    const { unmount } = render(
      <DesktopDashboardView
        user={{ id: 'ag-1', fullName: 'Apex Agency', username: 'apex_agency', role: 'AGENCY' }}
        onNavigate={() => {}}
        projects={[]}
        payments={[]}
        announcements={[]}
      />
    );
    expect(screen.queryByText(/Progress Report/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Daily Updates/i)).not.toBeInTheDocument();
    unmount();

    render(
      <MobileDashboard
        user={{ id: 'ag-1', fullName: 'Apex Agency', username: 'apex_agency', role: 'AGENCY', showPricing: false }}
        onNavigate={() => {}}
        projects={[]}
        announcements={[]}
      />
    );
    expect(screen.getByText('Projects')).toBeInTheDocument();
    expect(screen.queryByText('Payments')).not.toBeInTheDocument();
    expect(screen.queryByText('Chat')).not.toBeInTheDocument();
  });

  it('Desktop & Mobile Chat and Meetings enforce identical restrictions for AGENCY as CLIENT_VIEWER', () => {
    const { unmount: u1 } = render(
      <DesktopChatView
        user={{ id: 'ag-1', fullName: 'Apex Agency', role: 'AGENCY' }}
        projects={[]}
      />
    );
    expect(screen.getAllByText(/restricted/i).length).toBeGreaterThan(0);
    u1();

    const { unmount: u2 } = render(
      <MobileChatView
        userRole="AGENCY"
        projects={[]}
        onBack={() => {}}
      />
    );
    expect(screen.getAllByText(/restricted/i).length).toBeGreaterThan(0);
    u2();

    const { unmount: u3 } = render(
      <DesktopMeetingsView userRole="AGENCY" currentUserId="ag-1" meetings={[]} />
    );
    expect(screen.getByText(/Access Restricted/i)).toBeInTheDocument();
    u3();

    render(
      <MobileMeetingsView userRole="AGENCY" currentUserId="ag-1" onBack={() => {}} meetings={[]} />
    );
    expect(screen.getByText(/Access Restricted/i)).toBeInTheDocument();
  });

  it('Profile views display "Agency" (never "Client Viewer") when logged in as AGENCY', () => {
    const { unmount } = render(
      <ProfileSlidebar
        isOpen={true}
        onClose={() => {}}
        user={{
          id: 'ag-1',
          fullName: 'Apex Agency',
          username: 'apex_agency',
          role: 'AGENCY',
        }}
        onLogout={() => {}}
      />
    );
    expect(screen.getByText('Agency')).toBeInTheDocument();
    expect(screen.queryByText('Client Viewer')).not.toBeInTheDocument();
    unmount();

    render(
      <MobileProfileView
        user={{
          id: 'ag-1',
          fullName: 'Apex Agency',
          username: 'apex_agency',
          role: 'AGENCY',
        }}
        onBack={() => {}}
        onLogout={() => {}}
      />
    );
    expect(screen.getByText('Agency')).toBeInTheDocument();
    expect(screen.queryByText('Client Viewer')).not.toBeInTheDocument();
  });
});
