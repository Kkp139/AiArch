import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import React from 'react';
import { UploadModal } from '../src/components/vault/UploadModal';

describe('Vault Upload Modal & Strict Filename Validation', () => {
  it('blocks upload and shows visible format hint when file does not adhere to naming standard', async () => {
    const onUploadMock = vi.fn();
    render(
      <UploadModal
        projectCode="LAP"
        isOpen={true}
        onClose={() => {}}
        onUpload={onUploadMock}
      />
    );

    // Visible format hint + example must always be shown near the file input
    expect(screen.getByText(/\[ProjectCode\]_\[Category\]_\[SubCategory\]_\[FileName\]/i)).toBeInTheDocument();
    expect(screen.getByText(/LAP_SITE_Main_Plan\.pdf/i)).toBeInTheDocument();

    const fileInput = screen.getByLabelText(/select file/i);
    const unformattedFile = new File(['mock content'], 'unformatted_name.dwg', {
      type: 'image/vnd.dwg',
    });

    fireEvent.change(fileInput, { target: { files: [unformattedFile] } });

    expect(
      await screen.findByText(/Upload Blocked: Invalid Filename/i)
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /upload document/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /upload to 03_OTHER/i })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /rename now/i })).toBeInTheDocument();
  });

  it('allows user to rename inline to match naming convention and routes to designated folder', async () => {
    const onUploadMock = vi.fn();
    render(
      <UploadModal
        projectCode="LAP"
        isOpen={true}
        onClose={() => {}}
        onUpload={onUploadMock}
      />
    );

    const fileInput = screen.getByLabelText(/select file/i);
    const unformattedFile = new File(['mock content'], 'unformatted_name.dwg', {
      type: 'image/vnd.dwg',
    });

    fireEvent.change(fileInput, { target: { files: [unformattedFile] } });

    const renameBtn = await screen.findByRole('button', { name: /rename now/i });
    fireEvent.click(renameBtn);

    const renameInput = screen.getByPlaceholderText(/enter formatted filename/i);
    fireEvent.change(renameInput, { target: { value: 'LAP_ARCH_PLANS_GroundFloor_v1.dwg' } });

    const applyRenameBtn = screen.getByRole('button', { name: /apply rename/i });
    fireEvent.click(applyRenameBtn);

    await waitFor(() => {
      expect(screen.queryByText(/Upload Blocked: Invalid Filename/i)).not.toBeInTheDocument();
    });

    const uploadBtn = screen.getByRole('button', { name: /upload document/i });
    fireEvent.click(uploadBtn);

    expect(onUploadMock).toHaveBeenCalledWith(
      expect.objectContaining({
        finalFileName: 'LAP_ARCH_PLANS_GroundFloor_v1.dwg',
        routedCategory: '01_SITE_DRGS',
      })
    );
  });

  it('routes OTHER token explicitly to 16_OTHER when filename matches standard format', async () => {
    const onUploadMock = vi.fn();
    render(
      <UploadModal
        projectCode="LAP"
        isOpen={true}
        onClose={() => {}}
        onUpload={onUploadMock}
      />
    );

    const fileInput = screen.getByLabelText(/select file/i);
    const otherFile = new File(['mock content'], 'LAP_OTHER_Ref_Sketch.png', {
      type: 'image/png',
    });

    fireEvent.change(fileInput, { target: { files: [otherFile] } });

    const uploadBtn = await screen.findByRole('button', { name: /upload document/i });
    fireEvent.click(uploadBtn);

    expect(onUploadMock).toHaveBeenCalledWith(
      expect.objectContaining({
        finalFileName: 'LAP_OTHER_Ref_Sketch.png',
        routedCategory: '16_OTHER',
      })
    );
  });
});
