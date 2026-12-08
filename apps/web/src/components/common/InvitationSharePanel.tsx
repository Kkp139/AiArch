import React, { useState, useEffect } from 'react';
import { Copy, Check, MessageCircle, Link2 } from 'lucide-react';
import { formatWhatsAppWaNumber } from '../../utils/phone';

export interface InvitationSharePanelProps {
  setupLink: string;
  invitationTemplate: string;
  recipientMobile?: string | null;
  recipientName?: string;
}

export const InvitationSharePanel: React.FC<InvitationSharePanelProps> = ({
  setupLink,
  invitationTemplate,
  recipientMobile,
  recipientName,
}) => {
  const [messageText, setMessageText] = useState(invitationTemplate || setupLink);
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedMsg, setCopiedMsg] = useState(false);

  useEffect(() => {
    setMessageText(invitationTemplate || setupLink);
    setCopiedLink(false);
    setCopiedMsg(false);
  }, [setupLink, invitationTemplate]);

  const copyToClipboard = async (text: string, which: 'link' | 'msg') => {
    try {
      await navigator.clipboard?.writeText(text);
    } catch {}
    if (which === 'link') {
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
    } else {
      setCopiedMsg(true);
      setTimeout(() => setCopiedMsg(false), 2000);
    }
  };

  const waNumber = formatWhatsAppWaNumber(recipientMobile);
  const waHref = waNumber
    ? `https://wa.me/${waNumber}?text=${encodeURIComponent(messageText)}`
    : `https://wa.me/?text=${encodeURIComponent(messageText)}`;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
      {/* 1. Setup Link Box + Copy Link Button (only shown when setupLink is present) */}
      {Boolean(setupLink && setupLink.trim()) && (
        <div
          style={{
            padding: '12px 14px',
            borderRadius: '12px',
            backgroundColor: '#FAF8F5',
            border: '1px solid #EAE4DA',
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '8px',
              marginBottom: '6px',
            }}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '12px', fontWeight: 700, color: '#352618' }}>
              <Link2 size={14} color="#BF935A" />
              <span>Single-Use Setup Link</span>
            </span>
            <button
              type="button"
              onClick={() => void copyToClipboard(setupLink, 'link')}
              data-testid="copy-setup-link-btn"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
                padding: '5px 10px',
                borderRadius: '8px',
                border: '1px solid #E5DFD5',
                backgroundColor: copiedLink ? '#ECFDF3' : '#FFFFFF',
                color: copiedLink ? '#027A48' : '#352618',
                fontSize: '12px',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              {copiedLink ? <Check size={13} /> : <Copy size={13} />}
              <span>{copiedLink ? 'Link Copied' : 'Copy Link'}</span>
            </button>
          </div>

          <div
            style={{
              fontSize: '12px',
              fontFamily: 'monospace',
              wordBreak: 'break-all',
              color: '#4B5563',
              backgroundColor: '#FFFFFF',
              padding: '8px 10px',
              borderRadius: '8px',
              border: '1px solid #EFECE6',
            }}
          >
            {setupLink}
          </div>
        </div>
      )}

      {/* 2. Editable Invitation Message Box + Copy Message & WhatsApp Buttons */}
      <div
        style={{
          padding: '12px 14px',
          borderRadius: '12px',
          backgroundColor: '#FFFFFF',
          border: '1px solid #EAE7E3',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
          <label
            htmlFor="invite-message-textarea"
            style={{ fontSize: '12px', fontWeight: 700, color: '#352618' }}
          >
            Invitation Message {recipientName ? `for ${recipientName}` : ''} (Editable)
          </label>
          {waNumber && (
            <span style={{ fontSize: '11px', color: '#686869', fontWeight: 600 }}>
              WhatsApp: +{waNumber}
            </span>
          )}
        </div>

        <textarea
          id="invite-message-textarea"
          rows={5}
          value={messageText}
          onChange={(e) => setMessageText(e.target.value)}
          data-testid="invite-message-textarea"
          style={{
            width: '100%',
            padding: '10px',
            borderRadius: '9px',
            border: '1px solid #D1D5DB',
            fontSize: '12.5px',
            lineHeight: 1.45,
            fontFamily: 'inherit',
            color: '#111827',
            resize: 'vertical',
            boxSizing: 'border-box',
          }}
        />

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginTop: '10px' }}>
          <button
            type="button"
            onClick={() => void copyToClipboard(messageText, 'msg')}
            data-testid="copy-invitation-message-btn"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '8px 14px',
              borderRadius: '9px',
              border: 'none',
              backgroundColor: '#BF935A',
              color: '#FFFFFF',
              fontSize: '12.5px',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            {copiedMsg ? <Check size={14} /> : <Copy size={14} />}
            <span>{copiedMsg ? 'Message Copied!' : 'Copy Invitation Message'}</span>
          </button>

          <a
            href={waHref}
            target="_blank"
            rel="noopener noreferrer"
            data-testid="whatsapp-invite-link"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '8px 14px',
              borderRadius: '9px',
              border: 'none',
              backgroundColor: '#16A34A',
              color: '#FFFFFF',
              fontSize: '12.5px',
              fontWeight: 600,
              textDecoration: 'none',
              cursor: 'pointer',
            }}
          >
            <MessageCircle size={14} />
            <span>Send via WhatsApp</span>
          </a>
        </div>
      </div>
    </div>
  );
};
