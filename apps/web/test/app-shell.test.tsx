import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { AppShell } from '../src/app-shell';

afterEach(cleanup);

describe('AppShell', () => {
  it('shows the product name as the page heading', () => {
    render(<AppShell />);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Chatlab');
  });

  it('renders a main landmark for the content', () => {
    render(<AppShell />);
    expect(screen.getByRole('main')).toBeTruthy();
  });
});
