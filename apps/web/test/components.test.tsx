import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ReactElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Button } from '../src/components/Button';
import { ErrorState } from '../src/components/ErrorState';
import { Skeleton } from '../src/components/Skeleton';
import { useToast } from '../src/components/Toast';

afterEach(cleanup);

describe('Button', () => {
  it('is a non-submitting button of the chosen variant', () => {
    render(<Button variant="danger">Remove</Button>);
    const button = screen.getByRole('button', { name: 'Remove' });
    expect(button.getAttribute('type')).toBe('button');
    expect(button.className).toContain('button-danger');
  });
});

describe('Skeleton', () => {
  it('accepts a custom label', () => {
    render(<Skeleton label="Loading messages" />);
    expect(screen.getByRole('status', { name: 'Loading messages' })).toBeTruthy();
  });
});

describe('ErrorState', () => {
  it('announces the message, shows the request id and calls retry', () => {
    const onRetry = vi.fn();
    render(<ErrorState message="Broken" requestId="req-9" onRetry={onRetry} />);
    expect(screen.getByRole('alert').textContent).toContain('Request id: req-9');
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(onRetry).toHaveBeenCalledOnce();
  });
});

describe('Toast', () => {
  it('announces the message politely and disappears after six seconds', () => {
    vi.useFakeTimers();
    function Host(): ReactElement {
      const { toast, showToast } = useToast();
      return (
        <>
          <button
            type="button"
            onClick={() => {
              showToast('Saved it');
            }}
          >
            Go
          </button>
          {toast}
        </>
      );
    }
    render(<Host />);
    fireEvent.click(screen.getByRole('button', { name: 'Go' }));
    expect(screen.getByRole('status').textContent).toBe('Saved it');
    act(() => {
      vi.advanceTimersByTime(5900);
    });
    expect(screen.getByRole('status')).toBeTruthy();
    act(() => {
      vi.advanceTimersByTime(200);
    });
    expect(screen.queryByRole('status')).toBeNull();
    vi.useRealTimers();
  });
});
