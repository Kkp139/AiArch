import React, { useState } from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { IndianPhoneInput } from '../src/components/common/IndianPhoneInput';
import { InvitationSharePanel } from '../src/components/common/InvitationSharePanel';
import { isValidIndianTenDigits, formatIndianE164, formatWhatsAppWaNumber } from '../src/utils/phone';

describe('Indian 10-Digit Mobile Validation & Fixed +91 Prefix', () => {
  it('validates Indian 10-digit numbers starting with 6-9 and rejects invalid ones', () => {
    expect(isValidIndianTenDigits('9876543210')).toBe(true);
    expect(isValidIndianTenDigits('6000000001')).toBe(true);
    expect(isValidIndianTenDigits('1212111111')).toBe(false);
    expect(isValidIndianTenDigits('987654321')).toBe(false);
    expect(isValidIndianTenDigits('98765432101')).toBe(false);
    expect(formatIndianE164('9876543210')).toBe('+919876543210');
    expect(formatWhatsAppWaNumber('+91 98765 43210')).toBe('919876543210');
  });

  it('IndianPhoneInput renders locked +91 prefix and clamps input to 10 numeric digits', () => {
    const Wrapper = () => {
      const [val, setVal] = useState('');
      return <IndianPhoneInput value={val} onChange={setVal} data-testid="phone-input" />;
    };
    render(<Wrapper />);

    expect(screen.getByText('+91')).toBeInTheDocument();
    const input = screen.getByTestId('phone-input') as HTMLInputElement;
    fireEvent.change(input, { target: { value: '98abc76543210999' } });
    expect(input.value).toBe('9876543210');
  });
});

describe('InvitationSharePanel (Copy Link, Editable Message & Dynamic WhatsApp)', () => {
  const writeTextMock = vi.fn().mockResolvedValue(undefined);

  beforeEach(() => {
    writeTextMock.mockClear();
    Object.assign(navigator, {
      clipboard: { writeText: writeTextMock },
    });
  });

  it('copies setupLink on Copy Link, allows editing message, and updates WhatsApp href dynamically', () => {
    const setupLink = 'https://aandfdesign.sahajai.tech/setup-password?token=abc123';
    const template = `A&F Design | Studio Invitation\nPassword setup: ${setupLink}`;

    render(
      <InvitationSharePanel
        setupLink={setupLink}
        invitationTemplate={template}
        recipientMobile="+919876543210"
        recipientName="Kamal Staff"
      />
    );

    // 1. Copy Link copies ONLY the setupLink
    fireEvent.click(screen.getByTestId('copy-setup-link-btn'));
    expect(writeTextMock).toHaveBeenCalledWith(setupLink);

    // 2. Edit Invitation Message and copy edited text
    const textarea = screen.getByTestId('invite-message-textarea') as HTMLTextAreaElement;
    fireEvent.change(textarea, { target: { value: 'Custom welcome message for Kamal' } });

    fireEvent.click(screen.getByTestId('copy-invitation-message-btn'));
    expect(writeTextMock).toHaveBeenLastCalledWith('Custom welcome message for Kamal');

    // 3. WhatsApp link uses dynamic recipient mobile + edited message
    const waLink = screen.getByTestId('whatsapp-invite-link') as HTMLAnchorElement;
    expect(waLink.href).toBe(
      'https://wa.me/919876543210?text=Custom%20welcome%20message%20for%20Kamal'
    );
  });
});
