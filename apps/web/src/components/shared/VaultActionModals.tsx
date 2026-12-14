import React, { useEffect, useState } from 'react';
import { Copy, FolderInput, FolderPlus, Pencil, Trash2, X } from 'lucide-react';
import { RequiredMark } from '../common/RequiredMark';

export interface VaultFolderTarget {
  id: string;
  categoryCode: string;
  folderName: string;
  phaseGroup: string;
  isCustom?: boolean;
  isPhaseRoot?: boolean;
  isCounted?: boolean;
}

export type DocumentActionMode = 'move' | 'copy' | 'rename' | 'delete';

interface VaultDocumentActionModalProps {
  isOpen: boolean;
  mode: DocumentActionMode;
  documentId: string;
  documentName: string;
  currentFolderId: string;
  folders: VaultFolderTarget[];
  busy?: boolean;
  error?: string | null;
  onClose: () => void;
  onSubmitMove: (documentId: string, targetFolderId: string, reason: string) => Promise<void>;
  onSubmitCopy: (documentId: string, targetFolderId: string, reason: string) => Promise<void>;
  onSubmitRename: (documentId: string, newFileName: string, reason: string) => Promise<void>;
  onSubmitDelete: (documentId: string, reason: string) => Promise<void>;
}

function formatPhaseDisplay(phaseGroup: string): string {
  const upper = (phaseGroup || '').trim().toUpperCase();
  if (upper === 'CONCEPT') return 'Concept Design';
  if (upper === 'CONSTRUCTION') return 'Construction Design';
  if (upper === 'OTHER') return 'Other';
  return phaseGroup;
}

export const VaultDocumentActionModal: React.FC<VaultDocumentActionModalProps> = ({
  isOpen,
  mode,
  documentId,
  documentName,
  currentFolderId,
  folders,
  busy = false,
  error = null,
  onClose,
  onSubmitMove,
  onSubmitCopy,
  onSubmitRename,
  onSubmitDelete,
}) => {
  const subFolders = folders.filter((f) => !f.isPhaseRoot);
  const [targetFolderId, setTargetFolderId] = useState('');
  const [newName, setNewName] = useState(documentName);
  const [reason, setReason] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setNewName(documentName);
    setReason('');
    setLocalError(null);
    const firstValid =
      mode === 'move'
        ? subFolders.find((f) => f.id !== currentFolderId)?.id || ''
        : subFolders[0]?.id || '';
    setTargetFolderId(firstValid);
  }, [isOpen, mode, documentId, documentName, currentFolderId]);

  if (!isOpen) return null;

  const groupedPhases = Array.from(new Set(subFolders.map((f) => f.phaseGroup)));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    const trimmedReason = reason.trim();
    if (trimmedReason.length < 2) {
      setLocalError('Please enter a reason (at least 2 characters).');
      return;
    }

    if (mode === 'move') {
      if (!targetFolderId || targetFolderId === currentFolderId) {
        setLocalError('Please select a different destination folder.');
        return;
      }
      await onSubmitMove(documentId, targetFolderId, trimmedReason);
    } else if (mode === 'copy') {
      if (!targetFolderId) {
        setLocalError('Please select a destination folder.');
        return;
      }
      await onSubmitCopy(documentId, targetFolderId, trimmedReason);
    } else if (mode === 'rename') {
      if (!newName.trim()) {
        setLocalError('File name is required.');
        return;
      }
      await onSubmitRename(documentId, newName.trim(), trimmedReason);
    } else {
      await onSubmitDelete(documentId, trimmedReason);
    }
  };

  const titleMap: Record<DocumentActionMode, { label: string; icon: React.ReactNode; btnLabel: string; danger?: boolean }> = {
    move: { label: 'Move File (Cut & Paste)', icon: <FolderInput size={17} color="#BF935A" />, btnLabel: 'Move Here' },
    copy: { label: 'Copy File to Folder', icon: <Copy size={17} color="#BF935A" />, btnLabel: 'Copy Here' },
    rename: { label: 'Rename File', icon: <Pencil size={17} color="#BF935A" />, btnLabel: 'Save Name' },
    delete: { label: 'Delete File', icon: <Trash2 size={17} color="#D92D20" />, btnLabel: 'Delete File', danger: true },
  };
  const cfg = titleMap[mode];
  const displayError = localError || error;

  return (
    <div
      role="dialog"
      aria-modal="true"
      data-testid="vault-document-action-modal"
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 1200,
        background: 'rgba(18, 16, 14, 0.56)',
        backdropFilter: 'blur(4px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '16px',
      }}
    >
      <form
        noValidate
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '100%',
          maxWidth: '460px',
          maxHeight: 'min(90vh, calc(100dvh - 32px))',
          background: '#FFFFFF',
          borderRadius: '18px',
          boxShadow: '0 24px 64px rgba(0,0,0,0.22)',
          overflow: 'hidden',
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        <div
          style={{
            padding: '15px 18px',
            borderBottom: '1px solid #EFECE6',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexShrink: 0,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            {cfg.icon}
            <h3 style={{ margin: 0, fontSize: '15.5px', fontWeight: 800, color: '#1D1D1F' }}>{cfg.label}</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#686869', padding: '4px' }}
          >
            <X size={17} />
          </button>
        </div>

        <div style={{ padding: '16px 18px', display: 'flex', flexDirection: 'column', gap: '12px', flex: 1, minHeight: 0, overflowY: 'auto' }}>
          <div style={{ fontSize: '12.5px', color: '#686869', background: '#FAF8F5', padding: '8px 11px', borderRadius: '10px', border: '1px solid #EAE5DD' }}>
            File: <strong style={{ color: '#1D1D1F' }}>{documentName}</strong>
          </div>

          {displayError && (
            <div
              role="alert"
              style={{
                fontSize: '12.5px',
                color: '#B42318',
                background: '#FEF3F2',
                border: '1px solid #FECDCA',
                borderRadius: '10px',
                padding: '9px 12px',
              }}
            >
              {displayError}
            </div>
          )}

          {(mode === 'move' || mode === 'copy') && (
            <div>
              <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, color: '#352618', marginBottom: '5px' }}>
                Destination Folder <RequiredMark />
              </label>
              <select
                aria-label="Destination Folder"
                value={targetFolderId}
                onChange={(e) => setTargetFolderId(e.target.value)}
                style={{
                  width: '100%',
                  padding: '10px 12px',
                  borderRadius: '10px',
                  border: '1px solid #D5CEC4',
                  fontSize: '13px',
                  background: '#FFFFFF',
                }}
              >
                {groupedPhases.map((phase) => (
                  <optgroup key={phase} label={formatPhaseDisplay(phase)}>
                    {subFolders
                      .filter((f) => f.phaseGroup === phase)
                      .map((f) => (
                        <option
                          key={f.id}
                          value={f.id}
                          disabled={mode === 'move' && f.id === currentFolderId}
                        >
                          {f.folderName}
                          {f.id === currentFolderId ? ' (Current)' : ''}
                        </option>
                      ))}
                  </optgroup>
                ))}
              </select>
            </div>
          )}

          {mode === 'rename' && (
            <div>
              <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, color: '#352618', marginBottom: '5px' }}>
                New File Name <RequiredMark />
              </label>
              <input
                type="text"
                required
                maxLength={255}
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                style={{
                  width: '100%',
                  padding: '10px 12px',
                  borderRadius: '10px',
                  border: '1px solid #D5CEC4',
                  fontSize: '13px',
                  boxSizing: 'border-box',
                }}
              />
            </div>
          )}

          <div>
            <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, color: '#352618', marginBottom: '5px' }}>
              Reason <RequiredMark />
            </label>
            <textarea
              required
              rows={2}
              maxLength={500}
              placeholder="Explain why you are making this change (e.g. Moving to Electrical folder, Superseded sheet, etc.)..."
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              data-testid="vault-action-reason-input"
              style={{
                width: '100%',
                padding: '9px 12px',
                borderRadius: '10px',
                border: '1px solid #D5CEC4',
                fontSize: '13px',
                fontFamily: 'inherit',
                boxSizing: 'border-box',
              }}
            />
          </div>
        </div>

        <div
          style={{
            padding: '12px 18px',
            borderTop: '1px solid #EFECE6',
            display: 'flex',
            justifyContent: 'flex-end',
            gap: '8px',
            flexShrink: 0,
          }}
        >
          <button
            type="button"
            onClick={onClose}
            style={{
              padding: '9px 14px',
              borderRadius: '10px',
              border: '1px solid #E5DFD5',
              background: '#FAF8F5',
              color: '#352618',
              fontSize: '13px',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={busy}
            data-testid="vault-action-submit-btn"
            style={{
              padding: '9px 16px',
              borderRadius: '10px',
              border: 'none',
              background: cfg.danger ? '#D92D20' : '#352618',
              color: '#FFFFFF',
              fontSize: '13px',
              fontWeight: 700,
              cursor: busy ? 'not-allowed' : 'pointer',
              opacity: busy ? 0.65 : 1,
            }}
          >
            {busy ? 'Saving...' : cfg.btnLabel}
          </button>
        </div>
      </form>
    </div>
  );
};

interface VaultFolderModalProps {
  isOpen: boolean;
  mode: 'create-phase' | 'create-subfolder' | 'rename';
  phaseOptions: string[];
  initialPhase?: string;
  initialName?: string;
  initialIsCounted?: boolean;
  busy?: boolean;
  error?: string | null;
  onClose: () => void;
  onSubmit: (data: {
    folderName: string;
    phaseGroup: string;
    isPhaseRoot: boolean;
    isCounted: boolean;
  }) => Promise<void>;
}

export const VaultFolderModal: React.FC<VaultFolderModalProps> = ({
  isOpen,
  mode,
  phaseOptions,
  initialPhase = 'CONCEPT',
  initialName = '',
  initialIsCounted = true,
  busy = false,
  error = null,
  onClose,
  onSubmit,
}) => {
  const [folderName, setFolderName] = useState(initialName);
  const [phaseGroup, setPhaseGroup] = useState(initialPhase);
  const [isCounted, setIsCounted] = useState(initialIsCounted);
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setFolderName(initialName);
    setPhaseGroup(initialPhase || phaseOptions[0] || 'CONCEPT');
    setIsCounted(initialIsCounted);
    setLocalError(null);
  }, [isOpen, initialName, initialPhase, initialIsCounted]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    if (folderName.trim().length < 2) {
      setLocalError('Folder name must be at least 2 characters.');
      return;
    }
    await onSubmit({
      folderName: folderName.trim(),
      phaseGroup: mode === 'create-phase' ? folderName.trim() : phaseGroup,
      isPhaseRoot: mode === 'create-phase',
      isCounted: mode === 'create-phase' ? false : isCounted,
    });
  };

  const displayError = localError || error;

  return (
    <div
      role="dialog"
      aria-modal="true"
      data-testid="vault-folder-modal"
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 1200,
        background: 'rgba(18, 16, 14, 0.56)',
        backdropFilter: 'blur(4px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '16px',
      }}
    >
      <form
        noValidate
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '100%',
          maxWidth: '430px',
          maxHeight: 'min(90vh, calc(100dvh - 32px))',
          background: '#FFFFFF',
          borderRadius: '18px',
          boxShadow: '0 24px 64px rgba(0,0,0,0.22)',
          overflow: 'hidden',
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        <div
          style={{
            padding: '15px 18px',
            borderBottom: '1px solid #EFECE6',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexShrink: 0,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <FolderPlus size={17} color="#BF935A" />
            <h3 style={{ margin: 0, fontSize: '15.5px', fontWeight: 800, color: '#1D1D1F' }}>
              {mode === 'create-phase'
                ? 'New Top-Level Folder (Phase)'
                : mode === 'create-subfolder'
                  ? 'New Sub-Folder'
                  : 'Edit Custom Folder'}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close folder modal"
            style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#686869', padding: '4px' }}
          >
            <X size={17} />
          </button>
        </div>

        <div style={{ padding: '16px 18px', display: 'flex', flexDirection: 'column', gap: '12px', flex: 1, minHeight: 0, overflowY: 'auto' }}>
          {displayError && (
            <div
              role="alert"
              style={{
                fontSize: '12.5px',
                color: '#B42318',
                background: '#FEF3F2',
                border: '1px solid #FECDCA',
                borderRadius: '10px',
                padding: '9px 12px',
              }}
            >
              {displayError}
            </div>
          )}

          {mode === 'create-subfolder' && (
            <div>
              <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, color: '#352618', marginBottom: '5px' }}>
                Parent Phase <RequiredMark />
              </label>
              <select
                aria-label="Parent Phase"
                value={phaseGroup}
                onChange={(e) => setPhaseGroup(e.target.value)}
                style={{
                  width: '100%',
                  padding: '10px 12px',
                  borderRadius: '10px',
                  border: '1px solid #D5CEC4',
                  fontSize: '13px',
                  background: '#FFFFFF',
                }}
              >
                {phaseOptions.map((p) => (
                  <option key={p} value={p}>
                    {formatPhaseDisplay(p)}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, color: '#352618', marginBottom: '5px' }}>
              Folder Name <RequiredMark />
            </label>
            <input
              type="text"
              required
              maxLength={80}
              placeholder={mode === 'create-phase' ? 'e.g. New Design, Interior Add-ons' : 'e.g. 17 Lighting Layout'}
              value={folderName}
              onChange={(e) => setFolderName(e.target.value)}
              data-testid="vault-folder-name-input"
              style={{
                width: '100%',
                padding: '10px 12px',
                borderRadius: '10px',
                border: '1px solid #D5CEC4',
                fontSize: '13px',
                boxSizing: 'border-box',
              }}
            />
          </div>

          {mode !== 'create-phase' && (
            <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12.5px', color: '#352618', cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={isCounted}
                onChange={(e) => setIsCounted(e.target.checked)}
              />
              <span>Count this folder in Project Progress Report (%)</span>
            </label>
          )}
        </div>

        <div
          style={{
            padding: '12px 18px',
            borderTop: '1px solid #EFECE6',
            display: 'flex',
            justifyContent: 'flex-end',
            gap: '8px',
            flexShrink: 0,
          }}
        >
          <button
            type="button"
            onClick={onClose}
            style={{
              padding: '9px 14px',
              borderRadius: '10px',
              border: '1px solid #E5DFD5',
              background: '#FAF8F5',
              color: '#352618',
              fontSize: '13px',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={busy}
            data-testid="vault-folder-submit-btn"
            style={{
              padding: '9px 16px',
              borderRadius: '10px',
              border: 'none',
              background: '#352618',
              color: '#FFFFFF',
              fontSize: '13px',
              fontWeight: 700,
              cursor: busy ? 'not-allowed' : 'pointer',
              opacity: busy ? 0.65 : 1,
            }}
          >
            {busy ? 'Saving...' : mode === 'rename' ? 'Save Folder' : 'Create Folder'}
          </button>
        </div>
      </form>
    </div>
  );
};
