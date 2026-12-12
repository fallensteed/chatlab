import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TimelineScreen } from '../src/screens/timeline/TimelineScreen';
import { AttachmentRow } from '../src/screens/timeline/AttachmentRow';
import { formatSize } from '../src/screens/timeline/format-size';
import { failure, installApi, json, ME, page } from './support';

const CHANNEL = '0192f0f0-0000-7000-8000-00000000c001';
const UPLOAD = '0192f0f0-0000-7000-8000-0000000000d1';
const create = `POST /api/channels/${CHANNEL}/uploads`;
const complete = `POST /api/uploads/${UPLOAD}/complete`;
const attachment = { id: UPLOAD, filename: 'a.png', contentType: 'image/png', sizeBytes: 2048 };

const sockets: FakeSocket[] = [];
const readyFrame = {
  type: 'ready',
  version: 1,
  id: '0192f0f0-0000-7000-8000-000000000700',
  at: '2026-12-12T10:00:00.000Z',
  scope: 'connection',
  serverId: null,
  channelId: null,
  seq: null,
  payload: { userId: ME.id, heartbeatSeconds: 30 },
};

class FakeSocket {
  constructor() {
    sockets.push(this);
  }
  readyState = 1;
  onmessage: ((message: MessageEvent<unknown>) => void) | null = null;
  onclose: (() => void) | null = null;
  send(): void {}
  close(): void {}
}

type XhrMode = 'ok' | 'reject' | 'error' | 'hold';
let xhrMode: XhrMode = 'ok';
const xhrLog: string[] = [];

class FakeXhr {
  status = 200;
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  upload: { onprogress: ((event: ProgressEvent) => void) | null } = { onprogress: null };
  open(method: string, url: string): void {
    xhrLog.push(`${method} ${url}`);
  }
  setRequestHeader(name: string, value: string): void {
    xhrLog.push(`${name}=${value}`);
  }
  send(): void {
    this.upload.onprogress?.({ lengthComputable: true, loaded: 1, total: 2 } as ProgressEvent);
    this.upload.onprogress?.({ lengthComputable: false } as ProgressEvent);
    if (xhrMode === 'hold') return;
    if (xhrMode === 'error') return this.onerror?.();
    this.status = xhrMode === 'reject' ? 403 : 200;
    this.onload?.();
  }
}

const created = () =>
  json(201, {
    uploadId: UPLOAD,
    putUrl: 'https://store.example/put',
    putHeaders: { 'x-h': '1' },
    expiresAt: '2026-12-12T11:00:00.000Z',
  });

const pick = (...files: File[]) => {
  fireEvent.change(screen.getByTestId('file-picker'), { target: { files } });
};
const renderScreen = () => {
  render(<TimelineScreen channelId={CHANNEL} userId={ME.id} role="member" />);
};
const goOnline = async (): Promise<void> => {
  await screen.findByLabelText('Message');
  act(() => {
    sockets.at(-1)?.onmessage?.(new MessageEvent('message', { data: JSON.stringify(readyFrame) }));
  });
};
const sendButton = () => screen.getByRole<HTMLButtonElement>('button', { name: 'Send' });
const png = () => new File(['x'], 'a.png', { type: 'image/png' });

beforeEach(() => {
  xhrMode = 'ok';
  sockets.length = 0;
  xhrLog.length = 0;
  vi.stubGlobal('WebSocket', FakeSocket);
  vi.stubGlobal('XMLHttpRequest', FakeXhr);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('composer attachments', () => {
  it('runs create, PUT and complete in order and reaches ready', async () => {
    const { calls } = installApi({
      [create]: created,
      [complete]: () => json(200, attachment),
      [`POST /api/channels/${CHANNEL}/messages`]: () => failure(500, 'INTERNAL'),
    });
    renderScreen();
    await goOnline();
    pick(new File(['x'], 'plain', { type: '' }));
    await waitFor(() => {
      expect(calls.map((c) => c.key)).toContain(complete);
    });
    expect(calls.find((c) => c.key === create)?.body).toMatchObject({
      contentType: 'application/octet-stream',
    });
    expect(xhrLog).toEqual(['PUT https://store.example/put', 'x-h=1']);
    expect(
      calls.map((c) => c.key).filter((k) => k !== `GET /api/channels/${CHANNEL}/messages`),
    ).toEqual([create, complete]);
    await waitFor(() => {
      expect(sendButton().disabled).toBe(false);
    });
    expect(screen.queryByRole('progressbar')).toBeNull();
  });

  it('shows a progressbar value and disables Send while uploading', async () => {
    xhrMode = 'hold';
    installApi({ [create]: created });
    renderScreen();
    await goOnline();
    pick(png());
    const bar = await screen.findByRole('progressbar');
    expect(bar.getAttribute('aria-valuenow')).toBe('50');
    expect(sendButton().disabled).toBe(true);
  });

  it('opens the native picker from the Attach button', async () => {
    installApi({});
    renderScreen();
    await goOnline();
    const click = vi.spyOn(screen.getByTestId('file-picker'), 'click');
    fireEvent.click(screen.getByRole('button', { name: 'Attach files' }));
    expect(click).toHaveBeenCalled();
  });

  it.each([
    ['PAYLOAD_TOO_LARGE', 413, 'Too large'],
    ['UNSUPPORTED_MEDIA_TYPE', 415, 'Type not allowed'],
    ['UPLOAD_REJECTED', 422, 'Upload failed'],
  ])('shows the reason for %s and offers Remove', async (code, status, words) => {
    installApi({ [create]: () => failure(status, code) });
    renderScreen();
    await goOnline();
    pick(png());
    expect((await screen.findByRole('alert')).textContent).toContain(words);
    fireEvent.click(screen.getByRole('button', { name: 'Remove a.png' }));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it.each(['reject', 'error'] as const)(
    'fails the chip when the store %s and Retry works',
    async (mode) => {
      xhrMode = mode;
      installApi({ [create]: created, [complete]: () => json(200, attachment) });
      renderScreen();
      await goOnline();
      pick(png());
      expect((await screen.findByRole('alert')).textContent).toContain('Upload failed');
      xhrMode = 'ok';
      fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
      await waitFor(() => {
        expect(screen.queryByRole('alert')).toBeNull();
      });
      await waitFor(() => {
        expect(sendButton().disabled).toBe(false);
      });
    },
  );

  it('fails the chip when complete is refused', async () => {
    installApi({ [create]: created, [complete]: () => failure(409, 'UPLOAD_REJECTED') });
    renderScreen();
    await goOnline();
    pick(png());
    expect((await screen.findByRole('alert')).textContent).toContain('Upload failed');
  });

  it('sends ready ids with an empty body and clears the chips', async () => {
    const { calls } = installApi({
      [create]: created,
      [complete]: () => json(200, attachment),
      [`POST /api/channels/${CHANNEL}/messages`]: () => failure(500, 'INTERNAL'),
    });
    renderScreen();
    await goOnline();
    pick(png());
    await waitFor(() => {
      expect(sendButton().disabled).toBe(false);
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => {
      expect(calls.some((c) => c.key.startsWith('POST') && c.key.endsWith('/messages'))).toBe(true);
    });
    const sent = calls.find((c) => c.key.endsWith('/messages') && c.key.startsWith('POST'));
    expect(sent?.body).toMatchObject({ attachmentIds: [UPLOAD] });
    expect(sent?.body).not.toHaveProperty('body');
    expect(screen.queryByRole('list', { name: 'Attachments' })).toBeNull();
    fireEvent.click(await screen.findByRole('button', { name: 'Retry' }));
    await waitFor(() => {
      expect(
        calls.filter((c) => c.key.endsWith('/messages') && c.key.startsWith('POST')),
      ).toHaveLength(2);
    });
  });

  it('keeps Send disabled with nothing to send, and refuses an 11th file', async () => {
    xhrMode = 'hold';
    installApi({ [create]: created });
    renderScreen();
    await goOnline();
    expect(sendButton().disabled).toBe(true);
    fireEvent.submit(sendButton().closest('form') as HTMLFormElement);
    pick(
      ...Array.from(
        { length: 11 },
        (_, n) => new File(['x'], `f${String(n)}`, { type: 'text/plain' }),
      ),
    );
    await screen.findByText(/up to 10 files/);
    expect(screen.getAllByRole('progressbar')).toHaveLength(10);
    fireEvent.click(screen.getByRole('button', { name: 'Remove f0' }));
    expect(screen.queryByText(/up to 10 files/)).toBeNull();
  });
});

describe('attachment row', () => {
  it('asks for the link on click, not on render, and opens it', async () => {
    const { calls } = installApi({
      [`GET /api/uploads/${UPLOAD}/download`]: () =>
        json(200, { url: 'https://store.example/get', expiresAt: '2026-12-12T11:00:00.000Z' }),
    });
    const open = vi.fn();
    vi.stubGlobal('open', open);
    render(
      <ul>
        <AttachmentRow attachment={{ ...attachment, contentType: 'application/pdf' }} />
      </ul>,
    );
    expect(calls).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'a.png (2 KB)' }));
    await waitFor(() => {
      expect(open).toHaveBeenCalledWith('https://store.example/get', '_blank', 'noopener');
    });
    expect(screen.queryByRole('img')).toBeNull();
  });

  it('shows the cannot-see text when the link is refused', async () => {
    installApi({ [`GET /api/uploads/${UPLOAD}/download`]: () => failure(404, 'NOT_FOUND') });
    render(
      <ul>
        <AttachmentRow attachment={{ ...attachment, contentType: 'application/pdf' }} />
      </ul>,
    );
    fireEvent.click(screen.getByRole('button'));
    expect((await screen.findByRole('alert')).textContent).toContain('You cannot see this file.');
  });
});

describe('image preview', () => {
  const link = () =>
    json(200, { url: 'https://store.example/get', expiresAt: '2026-12-12T11:00:00.000Z' });

  it('creates an object URL with no-store and revokes it on unmount', async () => {
    const create = vi.fn(() => 'blob:one');
    const revoke = vi.fn();
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: create, revokeObjectURL: revoke }));
    const calls: unknown[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn((path: string, init?: RequestInit) => {
        calls.push([path, init?.cache]);
        return Promise.resolve(path.startsWith('/api') ? link() : new Response('img'));
      }),
    );
    const view = render(
      <ul>
        <AttachmentRow attachment={attachment} />
      </ul>,
    );
    const image = await screen.findByRole('img', { name: 'Preview of a.png' });
    expect(image.getAttribute('src')).toBe('blob:one');
    expect(calls).toContainEqual(['https://store.example/get', 'no-store']);
    view.unmount();
    expect(revoke).toHaveBeenCalledWith('blob:one');
  });

  it.each(['link refused', 'bytes refused', 'network down', 'unmounted early'])(
    'shows nothing when %s',
    async (scenario) => {
      const create = vi.fn(() => 'blob:two');
      vi.stubGlobal(
        'URL',
        Object.assign(URL, { createObjectURL: create, revokeObjectURL: vi.fn() }),
      );
      let release: () => void = () => undefined;
      vi.stubGlobal(
        'fetch',
        vi.fn((path: string) => {
          if (path.startsWith('/api')) {
            return Promise.resolve(
              scenario === 'link refused' ? failure(404, 'NOT_FOUND') : link(),
            );
          }
          if (scenario === 'network down') return Promise.reject(new Error('down'));
          if (scenario === 'bytes refused')
            return Promise.resolve(new Response('', { status: 403 }));
          return new Promise<Response>((resolve) => {
            release = () => {
              resolve(new Response('img'));
            };
          });
        }),
      );
      const view = render(
        <ul>
          <AttachmentRow attachment={attachment} />
        </ul>,
      );
      if (scenario === 'unmounted early') {
        await waitFor(() => {
          expect(fetch).toHaveBeenCalledTimes(2);
        });
        view.unmount();
        await act(async () => {
          release();
          await Promise.resolve();
        });
      }
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 10));
      });
      expect(screen.queryByRole('img')).toBeNull();
      expect(create).not.toHaveBeenCalled();
    },
  );
});

describe('formatSize', () => {
  it('writes bytes, one decimal and whole numbers', () => {
    expect([
      formatSize(12),
      formatSize(1536),
      formatSize(20480),
      formatSize(5 * 1024 ** 3),
    ]).toEqual(['12 B', '1.5 KB', '20 KB', '5 GB']);
    expect(page([])).toBeDefined();
  });
});
