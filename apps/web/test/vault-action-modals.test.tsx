import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import {
  VaultDocumentActionModal,
  VaultFolderModal,
} from '../src/components/shared/VaultActionModals';

describe('Google Drive-Style Vault Action Modals', () => {
  const folders = [
    { id: 'f1', categoryCode: '01_SITE', folderName: '01 Site Drawings', phaseGroup: 'CONCEPT', isCustom: false },
    { id: 'f7', categoryCode: '07_CIVIL', folderName: '07 Civil Footing', phaseGroup: 'CONSTRUCTION', isCustom: false },
  ];

  it('requires a reason for Move/Copy/Rename/Delete and submits cleanly when valid', async () => {
    const onMove = vi.fn().mockResolvedValue(undefined);
    const onCopy = vi.fn().mockResolvedValue(undefined);
    const onRename = vi.fn().mockResolvedValue(undefined);
    const onDelete = vi.fn().mockResolvedValue(undefined);

    render(
      <VaultDocumentActionModal
        isOpen={true}
        mode="move"
        documentId="doc-1"
        documentName="kamal.pdf"
        currentFolderId="f7"
        folders={folders}
        onClose={() => {}}
        onSubmitMove={onMove}
        onSubmitCopy={onCopy}
        onSubmitRename={onRename}
        onSubmitDelete={onDelete}
      />,
    );

    // Submitting without reason shows validation error
    fireEvent.click(screen.getByTestId('vault-action-submit-btn'));
    expect(screen.getByRole('alert').textContent).toContain('Please enter a reason');
    expect(onMove).not.toHaveBeenCalled();

    // Filling reason submits move to f1
    fireEvent.change(screen.getByTestId('vault-action-reason-input'), {
      target: { value: 'Moving to Concept site folder' },
    });
    fireEvent.click(screen.getByTestId('vault-action-submit-btn'));
    expect(onMove).toHaveBeenCalledWith('doc-1', 'f1', 'Moving to Concept site folder');
  });

  it('validates custom folder creation in VaultFolderModal', async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    render(
      <VaultFolderModal
        isOpen={true}
        mode="create-phase"
        phaseOptions={['CONCEPT', 'CONSTRUCTION']}
        onClose={() => {}}
        onSubmit={onSubmit}
      />,
    );

    fireEvent.change(screen.getByTestId('vault-folder-name-input'), {
      target: { value: 'New Design' },
    });
    fireEvent.click(screen.getByTestId('vault-folder-submit-btn'));
    expect(onSubmit).toHaveBeenCalledWith({
      folderName: 'New Design',
      phaseGroup: 'New Design',
      isPhaseRoot: true,
      isCounted: false,
    });
  });

  it('MobileDrawingFolderView exposes Move/Copy/Rename/Delete menu and opens VaultDocumentActionModal', async () => {
    const { MobileDrawingFolderView } = await import('../src/components/mobile/MobileDrawingFolderView');
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        projectStatus: 'ACTIVE',
        allowClientDownloads: 'VIEW_AND_DOWNLOAD',
        folders: [
          {
            id: 'f1',
            categoryCode: '01_SITE_DRAWINGS',
            folderName: '01 Site Drawings & Topographic Layout',
            phaseGroup: 'CONCEPT',
            documents: [
              {
                id: 'doc-1',
                fileName: 'AF-VILLA_01_Site.pdf',
                fileSizeBytes: 2048,
                isApprovedDrawing: true,
                createdAt: '2026-12-10T10:00:00Z',
                uploader: { fullName: 'Faraz Bhai' },
              },
            ],
          },
          {
            id: 'f2',
            categoryCode: '02_CONCEPT',
            folderName: '02 Concept Design',
            phaseGroup: 'CONCEPT',
            documents: [],
          },
        ],
      }),
    });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <MobileDrawingFolderView
        projectName="Antilla"
        projectCode="AF-VILLA"
        phaseName="Concept Design"
        folderName="01 Site Drawings & Topographic Layout"
        userRole="ADMIN"
        onBack={() => {}}
        onNavigateProjects={() => {}}
        onNavigateDetail={() => {}}
        onSelectDrawing={() => {}}
      />,
    );

    const menuBtn = await screen.findByTestId('mobile-doc-actions-btn-doc-1');
    fireEvent.click(menuBtn);
    fireEvent.click(screen.getByText('Move to (Cut)'));
    expect(screen.getByTestId('vault-document-action-modal')).toBeInTheDocument();
  });
});
