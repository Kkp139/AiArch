import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import {
  buildVaultDeepLinkUrl,
  parseVaultDeepLinkUrl,
  splitTextWithVaultLinks,
  describeVaultDeepLink,
  validateVaultDeepLinkAccess,
} from '../src/utils/deepLink';
import { RichLinkText } from '../src/components/shared/RichLinkText';
import { CopyLinkButton } from '../src/components/shared/CopyLinkButton';
import { DesktopProjectsView } from '../src/components/desktop/DesktopProjectsView';
import { DesktopChatView } from '../src/components/desktop/DesktopChatView';
import { MobileProjectsView } from '../src/components/mobile/MobileProjectsView';
import { MobileProjectDetailView } from '../src/components/mobile/MobileProjectDetailView';
import { MobileDrawingFolderView } from '../src/components/mobile/MobileDrawingFolderView';
import { MobileDrawingSheetModal } from '../src/components/mobile/MobileDrawingSheetModal';
import { MobileChatView } from '../src/components/mobile/MobileChatView';
import { AnnouncementsPolicies } from '../src/pages/Announcements/AnnouncementsPolicies';
import { MobileAnnouncementsView } from '../src/components/mobile/MobileAnnouncementsView';

const ORIGIN = 'https://aandtdesign.sahajai.tech';

const SAMPLE_PROJECTS = [
  {
    id: 'p-1',
    projectCode: 'AF-VILLA',
    name: 'Courtyard Villa',
    category: 'Residential',
    siteLocation: 'Ahmedabad',
    status: 'ACTIVE',
    totalAgreedFee: 100000,
    advancePaymentReceived: 50000,
    allowClientDownloads: 'VIEW_AND_DOWNLOAD',
    showPricingClientLeader: true,
    showPricingClientViewer: false,
    allowClientMeetings: true,
    documentCount: 4,
    folderCount: 16,
    completionPercentage: 25,
    populatedFolders: 4,
  },
];

describe('Vault Deep-Link Utilities & Security Validation', () => {
  it('builds and parses all 4 hierarchy levels cleanly', () => {
    const rootUrl = buildVaultDeepLinkUrl({ projectCode: 'AF-VILLA' }, ORIGIN);
    expect(parseVaultDeepLinkUrl(rootUrl, ORIGIN)).toEqual({
      nav: 'vault',
      projectCode: 'AF-VILLA',
      phase: undefined,
      folder: undefined,
      docId: undefined,
    });

    const phaseUrl = buildVaultDeepLinkUrl({ projectCode: 'AF-VILLA', phase: 'CONCEPT' }, ORIGIN);
    expect(parseVaultDeepLinkUrl(phaseUrl, ORIGIN)).toEqual({
      nav: 'vault',
      projectCode: 'AF-VILLA',
      phase: 'CONCEPT',
      folder: undefined,
      docId: undefined,
    });

    const folderUrl = buildVaultDeepLinkUrl(
      { projectCode: 'AF-VILLA', phase: 'CONSTRUCTION', folder: '07_CIVIL_DRGS' },
      ORIGIN,
    );
    expect(parseVaultDeepLinkUrl(folderUrl, ORIGIN)).toEqual({
      nav: 'vault',
      projectCode: 'AF-VILLA',
      phase: 'CONSTRUCTION',
      folder: '07_CIVIL_DRGS',
      docId: undefined,
    });

    const docUrl = buildVaultDeepLinkUrl(
      { projectCode: 'AF-VILLA', phase: 'CONCEPT', folder: '01_SITE_DRGS', docId: 'doc-99' },
      ORIGIN,
    );
    expect(parseVaultDeepLinkUrl(docUrl, ORIGIN)).toEqual({
      nav: 'vault',
      projectCode: 'AF-VILLA',
      phase: 'CONCEPT',
      folder: '01_SITE_DRGS',
      docId: 'doc-99',
    });
    expect(describeVaultDeepLink(parseVaultDeepLinkUrl(docUrl, ORIGIN)!)).toBe(
      'AF-VILLA • Concept Design • 01_SITE_DRGS • Drawing',
    );
  });

  it('rejects external origins, javascript: schemes, and malformed URLs', () => {
    expect(parseVaultDeepLinkUrl('https://evil.example.com/?nav=vault&project=AF-VILLA', ORIGIN)).toBeNull();
    expect(parseVaultDeepLinkUrl('javascript:alert(1)', ORIGIN)).toBeNull();
    expect(parseVaultDeepLinkUrl('data:text/html,<script>alert(1)</script>', ORIGIN)).toBeNull();
    expect(parseVaultDeepLinkUrl(`${ORIGIN}/?nav=vault`, ORIGIN)).toBeNull();
    expect(parseVaultDeepLinkUrl(`${ORIGIN}/?nav=other&project=AF-VILLA`, ORIGIN)).toBeNull();
  });

  it('RichLinkText turns same-origin vault URLs into clickable chips and leaves external URLs as plain text', () => {
    const onOpen = vi.fn();
    const internalUrl = buildVaultDeepLinkUrl(
      { projectCode: 'AF-VILLA', phase: 'CONCEPT', folder: '01_SITE_DRGS' },
      ORIGIN,
    );
    const text = `Please check ${internalUrl}. Also ignore https://phishing.test/?nav=vault&project=AF-VILLA`;

    const segs = splitTextWithVaultLinks(text, ORIGIN);
    expect(segs.filter((s) => s.type === 'vault-link')).toHaveLength(1);

    render(<RichLinkText text={text} onOpenDeepLink={onOpen} allowedOrigin={ORIGIN} />);
    const chips = screen.getAllByTestId('vault-deep-link-chip');
    expect(chips).toHaveLength(1);
    expect(chips[0]).toHaveTextContent('Open: AF-VILLA • Concept Design • 01_SITE_DRGS');

    fireEvent.click(chips[0]);
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(onOpen.mock.calls[0][0]).toEqual({
      nav: 'vault',
      projectCode: 'AF-VILLA',
      phase: 'CONCEPT',
      folder: '01_SITE_DRGS',
      docId: undefined,
    });
  });
});

describe('CopyLinkButton & Desktop/Mobile 4-Level Parity', () => {
  beforeEach(() => {
    Object.assign(navigator, {
      clipboard: {
        writeText: vi.fn().mockResolvedValue(undefined),
      },
    });
  });

  it('CopyLinkButton copies URL and stops parent card click propagation', async () => {
    const parentClick = vi.fn();
    render(
      <div onClick={parentClick}>
        <CopyLinkButton
          target={{ projectCode: 'AF-VILLA', phase: 'CONCEPT', folder: '01_SITE_DRGS' }}
          testId="test-copy-btn"
        />
      </div>,
    );

    fireEvent.click(screen.getByTestId('test-copy-btn'));
    await waitFor(() => {
      expect(navigator.clipboard.writeText).toHaveBeenCalledWith(
        expect.stringContaining('?nav=vault&project=AF-VILLA&phase=CONCEPT&folder=01_SITE_DRGS'),
      );
    });
    expect(parentClick).not.toHaveBeenCalled();
  });

  it('DesktopProjectsView exposes copy link buttons on directory, phases, folders, sheets, and viewer', () => {
    const dir = render(
      <DesktopProjectsView
        userRole="ADMIN"
        projects={SAMPLE_PROJECTS}
        selectedProjectCode="AF-VILLA"
        initialView="list"
      />,
    );
    expect(screen.getByTestId('copy-link-project-AF-VILLA')).toBeInTheDocument();
    // Click project card to enter Phase Overview (Stage 2)
    fireEvent.click(screen.getByText('Courtyard Villa'));
    expect(screen.getByTestId('copy-link-project-header')).toBeInTheDocument();
    expect(screen.getByTestId('copy-link-phase-CONCEPT')).toBeInTheDocument();
    expect(screen.getByTestId('copy-link-phase-SITE_PHOTOS')).toBeInTheDocument();
    dir.unmount();

    render(
      <DesktopProjectsView
        userRole="ADMIN"
        projects={SAMPLE_PROJECTS}
        selectedProjectCode="AF-VILLA"
        initialView="vault"
      />,
    );
    expect(screen.getByTestId('copy-link-header-phase-CONCEPT')).toBeInTheDocument();
    expect(screen.getByTestId('copy-link-folder-01_SITE_DRGS')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('folder-card-01_SITE_DRGS'));
    expect(screen.getByTestId('copy-link-header-folder-01_SITE_DRGS')).toBeInTheDocument();
    expect(screen.getByTestId('copy-link-doc-row-01_SITE_DRGS-001')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('inspect-blueprint-01_SITE_DRGS-001'));
    expect(screen.getByTestId('copy-link-viewer-01_SITE_DRGS-001')).toBeInTheDocument();
  });

  it('Mobile views expose copy link buttons across project list, detail phases/folders, folder sheets, and sheet modal', () => {
    const onSelectCategory = vi.fn();
    const { unmount } = render(
      <MobileProjectsView projects={SAMPLE_PROJECTS} userRole="CLIENT_LEADER" viewMode="grid" />,
    );
    expect(screen.getByTestId('mobile-copy-link-project-AF-VILLA')).toBeInTheDocument();
    unmount();

    const detail = render(
      <MobileProjectDetailView
        project={SAMPLE_PROJECTS[0]}
        userRole="CLIENT_LEADER"
        onBack={vi.fn()}
        onSelectCategory={onSelectCategory}
        viewMode="grid"
      />,
    );
    expect(screen.getByTestId('mobile-copy-link-project-header')).toBeInTheDocument();
    expect(screen.getByTestId('mobile-copy-link-phase-CONCEPT')).toBeInTheDocument();
    fireEvent.click(screen.getByText('Concept Design'));
    expect(screen.getByTestId('mobile-copy-link-folder-01_SITE_DRGS')).toBeInTheDocument();
    detail.unmount();

    const folder = render(
      <MobileDrawingFolderView
        projectName="Courtyard Villa"
        projectCode="AF-VILLA"
        phaseName="Concept Design"
        folderName="Site Drawings"
        userRole="CLIENT_LEADER"
        onBack={vi.fn()}
        onSelectDrawing={vi.fn()}
      />,
    );
    expect(screen.getByTestId('mobile-copy-link-folder-header')).toBeInTheDocument();
    folder.unmount();

    render(
      <MobileDrawingSheetModal
        drawing={{
          id: 'doc-1',
          title: 'Site Plan',
          code: 'PDF',
          version: 'Approved',
          status: 'Approved',
          fileSize: '1 MB',
          uploadedBy: 'Admin',
          date: '15 Dec',
        }}
        projectName="Courtyard Villa"
        projectCode="AF-VILLA"
        phaseCode="CONCEPT"
        folderCode="01_SITE_DRGS"
        userRole="CLIENT_LEADER"
        onClose={vi.fn()}
      />,
    );
    expect(screen.getByTestId('mobile-copy-link-viewer-doc-1')).toBeInTheDocument();
  });

  it('Desktop and Mobile Chat render clickable vault deep links and invoke onOpenDeepLink', () => {
    const onOpenDesktop = vi.fn();
    const url = `${window.location.origin}/?nav=vault&project=AF-VILLA&phase=CONCEPT&folder=01_SITE_DRGS`;
    const msgs = [
      {
        id: 'm-1',
        senderName: 'Admin',
        senderRole: 'ADMIN' as const,
        text: `Updated drawing here: ${url}`,
        createdAt: new Date().toISOString(),
      },
    ];

    const desk = render(
      <DesktopChatView
        user={{ fullName: 'Client', role: 'CLIENT_LEADER' }}
        projects={SAMPLE_PROJECTS}
        activeProjectCode="AF-VILLA"
        messages={msgs}
        onOpenDeepLink={onOpenDesktop}
      />,
    );
    fireEvent.click(screen.getByTestId('vault-deep-link-chip'));
    expect(onOpenDesktop).toHaveBeenCalledTimes(1);
    desk.unmount();

    const onOpenMobile = vi.fn();
    render(
      <MobileChatView
        userRole="CLIENT_LEADER"
        userName="Client"
        projectCode="AF-VILLA"
        availableProjects={[]}
        messages={msgs}
        onOpenDeepLink={onOpenMobile}
        onBack={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByTestId('vault-deep-link-chip'));
    expect(onOpenMobile).toHaveBeenCalledTimes(1);
  });

  it('Desktop and Mobile Announcements render clickable vault links and access warning hint', async () => {
    const url = `${window.location.origin}/?nav=vault&project=AF-VILLA&phase=CONCEPT&folder=01_SITE_DRGS`;
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input: any) => {
      const u = String(input);
      if (u.includes('/api/announcements')) {
        return new Response(
          JSON.stringify({
            announcements: [
              {
                id: 'a-1',
                title: 'New Site Plan Uploaded',
                body: `Check latest plan: ${url}`,
                audience: 'ALL',
                audiences: ['ALL'],
                projectIds: [],
                isWithdrawn: false,
                publisherName: 'Admin',
                publisherRole: 'ADMIN',
                createdAt: new Date().toISOString(),
              },
            ],
          }),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify({ policies: [] }), { status: 200 });
    });

    const onOpenDeskAnn = vi.fn();
    const deskAnn = render(
      <AnnouncementsPolicies
        userRole="CLIENT_LEADER"
        authHeaders={{ Authorization: 'Bearer test' }}
        projects={SAMPLE_PROJECTS}
        onOpenDeepLink={onOpenDeskAnn}
      />,
    );
    const chip = await screen.findByTestId('vault-deep-link-chip');
    fireEvent.click(chip);
    expect(onOpenDeskAnn).toHaveBeenCalledTimes(1);
    deskAnn.unmount();

    const onOpenMobAnn = vi.fn();
    render(
      <MobileAnnouncementsView
        userRole="ADMIN"
        projects={SAMPLE_PROJECTS}
        authHeaders={{ Authorization: 'Bearer test' }}
        onOpenDeepLink={onOpenMobAnn}
        onBack={vi.fn()}
      />,
    );
    const mobChip = await screen.findByTestId('vault-deep-link-chip');
    fireEvent.click(mobChip);
    expect(onOpenMobAnn).toHaveBeenCalledTimes(1);

    fetchMock.mockRestore();
  });
});

describe('Deep-Link RBAC Access Control & Edge Cases (Negative & Boundary)', () => {
  const MIXED_PROJECTS = [
    { projectCode: 'AF-VILLA', status: 'ACTIVE' },
    { projectCode: 'AF-OLD', status: 'INACTIVE' },
  ];

  it('blocks unassigned client when clicking a project link not in their assigned projects', () => {
    const res = validateVaultDeepLinkAccess(
      { nav: 'vault', projectCode: 'SECRET-PRJ', phase: 'CONCEPT', folder: '01_SITE_DRGS' },
      { userRole: 'CLIENT_LEADER', projects: MIXED_PROJECTS, projectsLoaded: true },
    );
    expect(res).toEqual({
      allowed: false,
      reason: 'DENIED',
      message: 'You do not have access to this project or resource.',
    });
  });

  it('blocks non-Admin roles from INACTIVE project deep links while allowing Admin', () => {
    for (const role of ['STAFF', 'CLIENT_LEADER', 'CLIENT_VIEWER', 'AGENCY']) {
      const denied = validateVaultDeepLinkAccess(
        { nav: 'vault', projectCode: 'AF-OLD', phase: 'CONCEPT' },
        { userRole: role, projects: MIXED_PROJECTS, projectsLoaded: true },
      );
      expect(denied).toEqual({
        allowed: false,
        reason: 'DENIED',
        message: 'You do not have access to this project or resource.',
      });
    }

    const adminAllowed = validateVaultDeepLinkAccess(
      { nav: 'vault', projectCode: 'AF-OLD', phase: 'CONCEPT' },
      { userRole: 'ADMIN', projects: MIXED_PROJECTS, projectsLoaded: true },
    );
    expect(adminAllowed.allowed).toBe(true);
  });

  it('blocks non-Admin roles from Admin-only 17_SITE_PHOTOS deep links', () => {
    for (const role of ['STAFF', 'CLIENT_LEADER', 'CLIENT_VIEWER', 'AGENCY']) {
      const denied = validateVaultDeepLinkAccess(
        { nav: 'vault', projectCode: 'AF-VILLA', phase: 'SITE_PHOTOS', folder: '17_SITE_PHOTOS' },
        { userRole: role, projects: MIXED_PROJECTS, projectsLoaded: true },
      );
      expect(denied).toEqual({
        allowed: false,
        reason: 'DENIED',
        message: 'You do not have access to this project or resource.',
      });
    }
  });

  it('queues deep-link as PENDING while projects are still loading', () => {
    const pending = validateVaultDeepLinkAccess(
      { nav: 'vault', projectCode: 'AF-VILLA' },
      { userRole: 'CLIENT_LEADER', projects: [], projectsLoaded: false },
    );
    expect(pending).toEqual({ allowed: false, reason: 'PENDING' });
  });

  it('DesktopProjectsView shows graceful error banner when deep-linked folder or drawing is deleted', () => {
    const { unmount } = render(
      <DesktopProjectsView
        userRole="ADMIN"
        projects={SAMPLE_PROJECTS}
        selectedProjectCode="AF-VILLA"
        initialDeepLinkTarget={{
          nav: 'vault',
          projectCode: 'AF-VILLA',
          phase: 'CONCEPT',
          folder: 'DELETED_FOLDER_999',
        }}
      />,
    );
    expect(screen.getByText('Requested folder is no longer available.')).toBeInTheDocument();
    unmount();

    render(
      <DesktopProjectsView
        userRole="ADMIN"
        projects={SAMPLE_PROJECTS}
        selectedProjectCode="AF-VILLA"
        initialDeepLinkTarget={{
          nav: 'vault',
          projectCode: 'AF-VILLA',
          phase: 'CONCEPT',
          folder: '01_SITE_DRGS',
          docId: 'deleted-doc-id',
        }}
      />,
    );
    expect(screen.getByText('Requested drawing is no longer available.')).toBeInTheDocument();
  });

  it('Mobile OTHER phase deep-link and List View copy-link parity work across Desktop & Mobile', async () => {
    const desk = render(
      <DesktopProjectsView
        userRole="ADMIN"
        projects={SAMPLE_PROJECTS}
        selectedProjectCode="AF-VILLA"
        initialView="list"
      />,
    );
    fireEvent.click(screen.getByText('Courtyard Villa'));
    fireEvent.click(screen.getByLabelText('Phase list'));
    expect(screen.getByTestId('copy-link-phase-list-CONCEPT')).toBeInTheDocument();
    expect(screen.getByTestId('copy-link-phase-list-SITE_PHOTOS')).toBeInTheDocument();
    desk.unmount();

    const mobOther = render(
      <MobileProjectDetailView
        project={SAMPLE_PROJECTS[0]}
        userRole="CLIENT_LEADER"
        initialSelectedPhase="OTHER"
        deepLinkNonce={1}
        onBack={vi.fn()}
        onSelectCategory={vi.fn()}
        viewMode="grid"
      />,
    );
    expect(screen.getByText('03_OTHER')).toBeInTheDocument();
    mobOther.unmount();

    const mobList = render(
      <MobileProjectDetailView
        project={SAMPLE_PROJECTS[0]}
        userRole="ADMIN"
        onBack={vi.fn()}
        onSelectCategory={vi.fn()}
        viewMode="list"
      />,
    );
    expect(screen.getByTestId('mobile-copy-link-phase-list-CONCEPT')).toBeInTheDocument();
    expect(screen.getByTestId('mobile-copy-link-phase-list-CONSTRUCTION')).toBeInTheDocument();
    mobList.unmount();

    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ folders: [] }), { status: 200 }),
    );
    render(
      <MobileDrawingFolderView
        projectName="Courtyard Villa"
        projectCode="AF-VILLA"
        phaseName="Concept Design"
        folderName="DELETED_FOLDER_999"
        isDeepLinkOpen={true}
        userRole="ADMIN"
        onBack={vi.fn()}
        onSelectDrawing={vi.fn()}
      />,
    );
    expect(await screen.findByText('Requested folder is no longer available.')).toBeInTheDocument();
    fetchMock.mockRestore();
  });
});
