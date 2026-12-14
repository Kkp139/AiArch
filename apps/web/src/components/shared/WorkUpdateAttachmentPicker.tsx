import React, { useRef, useState } from 'react';
import { FileText, Image as ImageIcon, Loader2, Paperclip, Trash2, UploadCloud } from 'lucide-react';
import type { AuthHeadersInput } from '../mobile/mobileAuth';
import {
  ALLOWED_WORK_UPDATE_ACCEPT,
  formatAttachmentSize,
  MAX_WORK_UPDATE_ATTACHMENTS,
  uploadWorkUpdateAttachment,
  validateWorkUpdateAttachmentFile,
  type WorkUpdateAttachment,
} from '../../utils/workUpdateAttachments';

interface WorkUpdateAttachmentPickerProps {
  attachments: WorkUpdateAttachment[];
  onChange: (next: WorkUpdateAttachment[]) => void;
  headers?: AuthHeadersInput;
  disabled?: boolean;
  onError?: (msg: string | null) => void;
  compact?: boolean;
  uploadFile?: (file: File, headers?: AuthHeadersInput) => Promise<WorkUpdateAttachment>;
  requiredHint?: string;
}

export const WorkUpdateAttachmentPicker: React.FC<WorkUpdateAttachmentPickerProps> = ({
  attachments,
  onChange,
  headers,
  disabled = false,
  onError,
  compact = false,
  uploadFile = uploadWorkUpdateAttachment,
  requiredHint = 'At least 1 photo or PDF is required to log this work update.',
}) => {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [uploading, setUploading] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  const reportError = (msg: string | null) => {
    setLocalError(msg);
    if (onError) onError(msg);
  };

  const handleFilesSelected = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    reportError(null);

    const remaining = MAX_WORK_UPDATE_ATTACHMENTS - attachments.length;
    if (remaining <= 0) {
      reportError(`You can attach at most ${MAX_WORK_UPDATE_ATTACHMENTS} files.`);
      return;
    }

    const incoming = Array.from(fileList);
    if (incoming.length > remaining) {
      reportError(`Only ${remaining} more file(s) can be added (max ${MAX_WORK_UPDATE_ATTACHMENTS}).`);
    }

    const filesToUpload = incoming.slice(0, remaining);
    for (const file of filesToUpload) {
      const err = validateWorkUpdateAttachmentFile(file);
      if (err) {
        reportError(err);
        if (inputRef.current) inputRef.current.value = '';
        return;
      }
    }

    setUploading(true);
    try {
      const uploaded: WorkUpdateAttachment[] = [];
      for (const file of filesToUpload) {
        const item = await uploadFile(file, headers);
        uploaded.push(item);
      }
      onChange([...attachments, ...uploaded]);
    } catch (err: any) {
      reportError(err?.message || 'Failed to upload attachment.');
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  const handleRemove = (key: string) => {
    reportError(null);
    onChange(attachments.filter((a) => a.key !== key));
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
        <label style={{ fontSize: compact ? '11px' : '13px', fontWeight: 700, color: compact ? '#4A4A4C' : '#1D1D1F' }}>
          Photos / PDF Attachments <span style={{ color: '#D92D20' }}>*</span>{' '}
          <span style={{ fontWeight: 500, color: '#686869', fontSize: '11px' }}>
            (Min 1, Max {MAX_WORK_UPDATE_ATTACHMENTS} • 10 MB each)
          </span>
        </label>
        <span style={{ fontSize: '11px', fontWeight: 700, color: attachments.length > 0 ? '#027A48' : '#B54708' }}>
          {attachments.length}/{MAX_WORK_UPDATE_ATTACHMENTS}
        </span>
      </div>

      <input
        ref={inputRef}
        type="file"
        accept={ALLOWED_WORK_UPDATE_ACCEPT}
        multiple
        disabled={disabled || uploading || attachments.length >= MAX_WORK_UPDATE_ATTACHMENTS}
        onChange={(e) => void handleFilesSelected(e.target.files)}
        style={{ display: 'none' }}
        data-testid="work-update-file-input"
      />

      <button
        type="button"
        disabled={disabled || uploading || attachments.length >= MAX_WORK_UPDATE_ATTACHMENTS}
        onClick={() => inputRef.current?.click()}
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: '8px',
          padding: compact ? '10px 12px' : '12px 14px',
          borderRadius: '12px',
          border: '1.5px dashed #D3C8B8',
          background: '#FAF8F5',
          color: '#352618',
          fontSize: compact ? '12px' : '13px',
          fontWeight: 600,
          cursor: disabled || uploading || attachments.length >= MAX_WORK_UPDATE_ATTACHMENTS ? 'not-allowed' : 'pointer',
          opacity: disabled || attachments.length >= MAX_WORK_UPDATE_ATTACHMENTS ? 0.6 : 1,
        }}
      >
        {uploading ? (
          <>
            <Loader2 size={15} className="animate-spin" />
            <span>Uploading file...</span>
          </>
        ) : (
          <>
            <UploadCloud size={16} color="#BF935A" />
            <span>Upload Photos (PNG/JPG) or PDF</span>
          </>
        )}
      </button>

      {localError && (
        <div
          role="alert"
          style={{
            fontSize: '12px',
            color: '#B42318',
            background: '#FEF3F2',
            border: '1px solid #FECDCA',
            borderRadius: '8px',
            padding: '7px 10px',
          }}
        >
          {localError}
        </div>
      )}

      {attachments.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
          {attachments.map((att) => (
            <div
              key={att.key}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '8px',
                padding: '7px 10px',
                borderRadius: '10px',
                border: '1px solid #EAE5DD',
                background: '#FFFFFF',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
                {att.mimeType === 'application/pdf' ? (
                  <FileText size={15} color="#B42318" style={{ flexShrink: 0 }} />
                ) : (
                  <ImageIcon size={15} color="#027A48" style={{ flexShrink: 0 }} />
                )}
                <span style={{ fontSize: '12px', fontWeight: 600, color: '#1D1D1F', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {att.name}
                </span>
                {att.sizeBytes > 0 && (
                  <span style={{ fontSize: '11px', color: '#686869', flexShrink: 0 }}>
                    ({formatAttachmentSize(att.sizeBytes)})
                  </span>
                )}
              </div>
              <button
                type="button"
                disabled={disabled || uploading}
                onClick={() => handleRemove(att.key)}
                aria-label={`Remove ${att.name}`}
                style={{
                  border: 'none',
                  background: 'transparent',
                  color: '#B42318',
                  cursor: 'pointer',
                  padding: '4px',
                  display: 'flex',
                  alignItems: 'center',
                  flexShrink: 0,
                }}
              >
                <Trash2 size={14} />
              </button>
            </div>
          ))}
        </div>
      )}

      {attachments.length === 0 && !localError && requiredHint && (
        <div style={{ display: 'flex', alignItems: 'center', gap: '5px', fontSize: '11.5px', color: '#686869' }}>
          <Paperclip size={12} />
          <span>{requiredHint}</span>
        </div>
      )}
    </div>
  );
};
