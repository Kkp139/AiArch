import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { DesktopSettingsView } from '../src/components/desktop/DesktopSettingsView';
import { MobileSettingsView } from '../src/components/mobile/MobileSettingsView';

const settings = {
  firmName: 'QA Architecture',
  maxFileSizeMb: 65,
  allowedExtensions: '.pdf,.dwg',
  updateTriggerMode: 'INTERVAL',
};

afterEach(() => vi.unstubAllGlobals());

it('loads Desktop configuration and sends the settings API field names on save', async () => {
  const request = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ settings }) });
  vi.stubGlobal('fetch', request);
  render(<DesktopSettingsView userRole="ADMIN" initialTab="studio" />);
  const title = await screen.findByDisplayValue(settings.firmName);
  fireEvent.change(title, { target: { value: 'Renamed studio' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save Studio Settings' }));
  await screen.findByText('Studio configuration updated.');
  const save = request.mock.calls.find(([, options]) => options.method === 'PATCH');
  expect(JSON.parse(save?.[1].body)).toMatchObject({ ...settings, firmName: 'Renamed studio' });
  expect(JSON.parse(save?.[1].body).fixedUpdateSlots).toHaveLength(3);
});

it('loads a custom upload size and persists a Mobile settings change', async () => {
  const request = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ settings }) });
  vi.stubGlobal('fetch', request);
  render(<MobileSettingsView userRole="ADMIN" onBack={() => {}} />);
  const maxSize = await screen.findByDisplayValue('65 MB');
  fireEvent.change(maxSize, { target: { value: '100' } });
  await waitFor(() => expect(maxSize).toHaveValue('100'));
  expect(request.mock.calls.find(([, options]) => options.method === 'PATCH')?.[1].body)
    .toBe(JSON.stringify({ maxFileSizeMb: 100 }));
});
