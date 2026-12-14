// @vitest-environment jsdom
import React from 'react';
import { act, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dispatchRealtimeSync, useRealtimeSync } from '../src/hooks/useRealtimeSync';

describe('useRealtimeSync (Event-Driven Coalescing & Domain Filtering)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('coalesces burst af-realtime-sync events into a single callback after debounceMs', () => {
    const onSync = vi.fn();
    const Harness = () => {
      useRealtimeSync(['portfolio', 'documents'], onSync, true, 250);
      return null;
    };

    render(<Harness />);

    act(() => {
      dispatchRealtimeSync({ domain: 'portfolio', action: 'POST' });
      vi.advanceTimersByTime(50);
      dispatchRealtimeSync({ domain: 'documents', action: 'PATCH' });
      vi.advanceTimersByTime(50);
      dispatchRealtimeSync({ domain: 'portfolio', action: 'DELETE' });
    });

    // Not called yet during burst
    expect(onSync).not.toHaveBeenCalled();

    // Fires once after 250ms quiet window
    act(() => {
      vi.advanceTimersByTime(250);
    });
    expect(onSync).toHaveBeenCalledTimes(1);
    expect(onSync).toHaveBeenCalledWith(expect.objectContaining({ domain: 'portfolio', action: 'DELETE' }));
  });

  it('ignores unrelated domains and responds to wildcard "*" events', () => {
    const onSync = vi.fn();
    const Harness = () => {
      useRealtimeSync(['portfolio'], onSync, true, 0);
      return null;
    };

    render(<Harness />);

    act(() => {
      dispatchRealtimeSync({ domain: 'payments' });
    });
    expect(onSync).not.toHaveBeenCalled();

    act(() => {
      dispatchRealtimeSync({ domain: '*' });
    });
    expect(onSync).toHaveBeenCalledTimes(1);
  });
});
