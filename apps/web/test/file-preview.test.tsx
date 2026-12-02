import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { AuthenticatedFilePreview } from '../src/components/common/AuthenticatedFilePreview';

describe('AuthenticatedFilePreview', () => {
  const originalFetch = globalThis.fetch;
  const originalCreateObjectURL = URL.createObjectURL;
  const originalRevokeObjectURL = URL.revokeObjectURL;

  beforeEach(() => {
    URL.createObjectURL = vi.fn(() => 'blob:http://localhost/preview-blob');
    URL.revokeObjectURL = vi.fn();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    URL.createObjectURL = originalCreateObjectURL;
    URL.revokeObjectURL = originalRevokeObjectURL;
    vi.restoreAllMocks();
  });

  it('renders actual PDF inline via iframe when file is a PDF', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      blob: async () => new Blob(['%PDF-1.4'], { type: 'application/pdf' }),
    }) as any;

    render(
      <AuthenticatedFilePreview
        fileUrl="/api/vault/file?key=projects/AF/Site_Plan.pdf"
        fileName="Site_Plan.pdf"
        headers={{ Authorization: 'Bearer token-123' }}
      />
    );

    await waitFor(() => {
      expect(screen.getByTestId('pdf-file-preview')).toBeInTheDocument();
    });
    expect(screen.getByTestId('pdf-file-preview')).toHaveAttribute(
      'src',
      'blob:http://localhost/preview-blob'
    );
  });

  it('renders actual image when file is PNG/JPG', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      blob: async () => new Blob(['png-bytes'], { type: 'image/png' }),
    }) as any;

    render(
      <AuthenticatedFilePreview
        fileUrl="/api/vault/file?key=projects/AF/Elevation.png"
        fileName="Elevation.png"
        headers={{ Authorization: 'Bearer token-123' }}
      />
    );

    await waitFor(() => {
      expect(screen.getByTestId('image-file-preview')).toBeInTheDocument();
    });
    expect(screen.getByAltText('Elevation.png')).toHaveAttribute(
      'src',
      'blob:http://localhost/preview-blob'
    );
  });

  it('shows clear message and Download button for unsupported formats like DWG', () => {
    const onDownload = vi.fn();
    render(
      <AuthenticatedFilePreview
        fileUrl="/api/vault/file?key=projects/AF/Plan.dwg"
        fileName="Plan.dwg"
        onDownload={onDownload}
      />
    );

    expect(screen.getByTestId('unsupported-file-preview')).toBeInTheDocument();
    expect(
      screen.getByText("In this format can't visible here, so download it.")
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Download/i }));
    expect(onDownload).toHaveBeenCalledTimes(1);
  });
});
