import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(() => {
  vi.resetModules();
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

describe('main', () => {
  it('mounts the app into #root', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{}', { status: 401 })));
    document.body.innerHTML = '<div id="root"></div>';
    await import('../src/main');
    await vi.waitFor(() => {
      expect(document.querySelector('#root h1')?.textContent).toBe('Chatlab');
    });
  });

  it('fails loudly when index.html has no #root', async () => {
    await expect(import('../src/main')).rejects.toThrow('#root');
  });
});
