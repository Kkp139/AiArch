import React, { useState } from 'react';
import { AlertTriangle, Upload, X, Edit2 } from 'lucide-react';
import {
  FILENAME_FORMAT_HINT,
  getFilenameFormatExample,
  parseDrawingFilename,
} from '../../utils/drawingNaming';

export interface UploadResult {
  file: File;
  finalFileName: string;
  routedCategory: string;
}

export interface UploadModalProps {
  projectCode: string;
  isOpen: boolean;
  onClose: () => void;
  onUpload: (result: UploadResult) => void;
}

export function checkNamingConvention(
  filename: string,
  projectCode?: string
): { matches: boolean; routedCategory: string } {
  const res = parseDrawingFilename(filename, projectCode);
  return { matches: res.valid, routedCategory: res.categoryCode };
}

export function UploadModal({ projectCode, isOpen, onClose, onUpload }: UploadModalProps) {
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [currentFileName, setCurrentFileName] = useState('');
  const [isRenaming, setIsRenaming] = useState(false);
  const [renameInputValue, setRenameInputValue] = useState('');

  if (!isOpen) return null;

  const { valid: matches, categoryCode: routedCategory, suggestedRename } = parseDrawingFilename(
    currentFileName,
    projectCode
  );
  const showWarning = !!selectedFile && !matches;

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      const file = e.target.files[0];
      setSelectedFile(file);
      setCurrentFileName(file.name);
      const parsed = parseDrawingFilename(file.name, projectCode);
      setRenameInputValue(
        parsed.suggestedRename || `${projectCode}_SITE_Main_GroundFloor_v1.${file.name.split('.').pop() || 'pdf'}`
      );
      setIsRenaming(!parsed.valid);
    }
  };

  const handleApplyRename = () => {
    if (renameInputValue.trim()) {
      setCurrentFileName(renameInputValue.trim());
      setIsRenaming(false);
    }
  };

  const handleUploadConforming = () => {
    if (!selectedFile || !matches || !routedCategory) return;
    onUpload({
      file: selectedFile,
      finalFileName: currentFileName,
      routedCategory,
    });
    onClose();
  };

  return (
    <div
      style={{
        position: 'fixed',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        backgroundColor: 'rgba(0, 0, 0, 0.75)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '16px',
        zIndex: 1000,
        backdropFilter: 'blur(4px)',
      }}
    >
      <div
        style={{
          width: '540px',
          maxWidth: '90vw',
          maxHeight: 'min(90vh, calc(100dvh - 32px))',
          overflowY: 'auto',
          boxSizing: 'border-box',
          backgroundColor: 'var(--bg-secondary)',
          borderRadius: 'var(--radius-lg)',
          border: '1px solid var(--border-subtle)',
          boxShadow: 'var(--shadow-lg)',
          padding: '24px',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
          <h2 style={{ fontSize: '18px', fontWeight: 600, color: 'var(--text-primary)' }}>
            Upload Document - Project {projectCode}
          </h2>
          <button onClick={onClose} style={{ color: 'var(--text-secondary)' }}>
            <X size={20} />
          </button>
        </div>

        {/* File Input */}
        <div style={{ marginBottom: '20px' }}>
          <label
            htmlFor="file-upload"
            style={{
              display: 'block',
              fontSize: '13px',
              fontWeight: 500,
              color: 'var(--text-secondary)',
              marginBottom: '8px',
            }}
          >
            Select File:
          </label>
          <input
            id="file-upload"
            aria-label="select file"
            type="file"
            onChange={handleFileChange}
            style={{
              width: '100%',
              padding: '10px',
              backgroundColor: 'var(--bg-tertiary)',
              border: '1px solid var(--border-subtle)',
              borderRadius: 'var(--radius-md)',
              color: 'var(--text-primary)',
              fontSize: '13px',
            }}
          />
          <p style={{ fontSize: '12px', color: 'var(--text-secondary)', marginTop: '8px', lineHeight: 1.4 }}>
            Format: <code>{FILENAME_FORMAT_HINT}</code>
            <br />
            Example: <code>{getFilenameFormatExample(projectCode)}</code>
          </p>
        </div>

        {/* Non-conforming Blocking Error Banner */}
        {showWarning && (
          <div
            style={{
              backgroundColor: 'rgba(239, 68, 68, 0.1)',
              border: '1px solid #EF4444',
              borderRadius: 'var(--radius-md)',
              padding: '16px',
              marginBottom: '20px',
            }}
          >
            <div style={{ display: 'flex', gap: '12px', alignItems: 'flex-start' }}>
              <AlertTriangle size={20} color="#EF4444" style={{ flexShrink: 0, marginTop: '2px' }} />
              <div>
                <p style={{ fontSize: '13px', color: 'var(--text-primary)', fontWeight: 600, marginBottom: '4px' }}>
                  Upload Blocked: Invalid Filename
                </p>
                <p style={{ fontSize: '12px', color: 'var(--text-secondary)', marginBottom: '8px', lineHeight: 1.4 }}>
                  The filename <strong>"{currentFileName}"</strong> does not match the standard naming format:{' '}
                  <code>{FILENAME_FORMAT_HINT}</code>.
                </p>
                <p style={{ fontSize: '12px', color: 'var(--text-secondary)', marginBottom: '12px' }}>
                  Rename your file to match a valid category (e.g. <code>{suggestedRename}</code>, or use{' '}
                  <code>OTHER</code> for miscellaneous files) before uploading.
                </p>

                <button
                  type="button"
                  onClick={() => setIsRenaming(true)}
                  style={{
                    padding: '6px 14px',
                    backgroundColor: 'var(--accent-gold)',
                    color: '#0d0f12',
                    borderRadius: 'var(--radius-sm)',
                    fontSize: '12px',
                    fontWeight: 600,
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                  }}
                >
                  <Edit2 size={13} />
                  <span>Rename Now</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Inline Rename Box */}
        {isRenaming && (
          <div
            style={{
              padding: '14px',
              backgroundColor: 'var(--bg-tertiary)',
              border: '1px solid var(--border-strong)',
              borderRadius: 'var(--radius-md)',
              marginBottom: '20px',
            }}
          >
            <label style={{ display: 'block', fontSize: '12px', color: 'var(--text-secondary)', marginBottom: '6px' }}>
              Format: {FILENAME_FORMAT_HINT}
            </label>
            <div style={{ display: 'flex', gap: '8px' }}>
              <input
                type="text"
                placeholder="enter formatted filename"
                value={renameInputValue}
                onChange={(e) => setRenameInputValue(e.target.value)}
                style={{
                  flex: 1,
                  padding: '8px 12px',
                  backgroundColor: 'var(--bg-primary)',
                  border: '1px solid var(--border-subtle)',
                  borderRadius: 'var(--radius-sm)',
                  color: 'var(--text-primary)',
                  fontSize: '13px',
                }}
              />
              <button
                type="button"
                onClick={handleApplyRename}
                style={{
                  padding: '8px 14px',
                  backgroundColor: 'var(--accent-gold)',
                  color: '#0d0f12',
                  borderRadius: 'var(--radius-sm)',
                  fontSize: '12px',
                  fontWeight: 600,
                }}
              >
                Apply Rename
              </button>
            </div>
          </div>
        )}

        {/* Bottom Action Footer */}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
          <button
            type="button"
            onClick={onClose}
            style={{
              padding: '8px 16px',
              color: 'var(--text-secondary)',
              fontSize: '13px',
            }}
          >
            Cancel
          </button>

          {selectedFile && !showWarning && (
            <button
              type="button"
              onClick={handleUploadConforming}
              style={{
                padding: '8px 20px',
                backgroundColor: 'var(--accent-gold)',
                color: '#0d0f12',
                borderRadius: 'var(--radius-md)',
                fontSize: '13px',
                fontWeight: 600,
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
              }}
            >
              <Upload size={16} />
              <span>Upload Document</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
