import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { setBusinessScope } from '../../../../providers/urql.js';
import { UserContext, type UserInfo } from '../../../../providers/user-context.js';
import { clickOn, control } from '../../../../test-utils/forms.js';
import { renderWithRouter } from '../../../../test-utils/render-with-router.js';
import { BackupScreen } from '../index.js';

/** The backup page, against a server whose answers arrive as the test sends them. */

const { downloadFile, refreshAuth } = vi.hoisted(() => ({
  downloadFile: vi.fn<(file: File) => void>(),
  refreshAuth: vi.fn(async () => {}),
}));
vi.mock('../../../../helpers/files.js', async importOriginal => ({
  ...(await importOriginal<object>()),
  downloadFile,
}));
vi.mock('../../../../providers/urql.js', async importOriginal => ({
  ...(await importOriginal<object>()),
  refreshAuth,
}));

const GARDEN = { businessId: 'garden', businessName: 'Olive Garden Ltd', role: 'business_owner' };
const CLIENT = { businessId: 'client', businessName: 'A client', role: 'accountant' };
const DEMO = { businessId: 'demo', businessName: 'Demo company', role: 'demo_viewer' };

/** The record that ends every ZIP file. */
const ZIP_END = new Uint8Array(22);
ZIP_END.set([0x50, 0x4b, 0x05, 0x06]);

const fetchMock = vi.fn<typeof fetch>();
/** What the server sends, piece by piece. */
let server: ReadableStreamDefaultController<Uint8Array>;

function answerWithFile(): void {
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      server = controller;
    },
  });
  fetchMock.mockImplementation(async (_url, init) => {
    init?.signal?.addEventListener('abort', () => server.error(init.signal?.reason));
    return new Response(body, { headers: { 'content-type': 'application/zip' } });
  });
}

/** Lets the page take what the server just sent. */
const arrive = (send: () => void): Promise<void> =>
  act(async () => {
    send();
    await new Promise(resolve => setTimeout(resolve, 5));
  });

function open(memberships: UserInfo['context']['memberships'], adminBusinessId = '') {
  const context = { memberships, adminBusinessId } as UserInfo['context'];
  const { container, unmount } = renderWithRouter(
    <UserContext.Provider value={{ userContext: { context }, setUserContext: () => {} }}>
      <BackupScreen />
    </UserContext.Provider>,
  );
  const status = () => container.querySelector('[aria-live="polite"]')?.textContent ?? null;
  return { container, unmount, status };
}

const sentTo = (): unknown => JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-03T10:00:00Z') });
  vi.stubGlobal('fetch', fetchMock);
  answerWithFile();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  fetchMock.mockReset();
  downloadFile.mockReset();
  refreshAuth.mockClear();
});

describe('BackupScreen', () => {
  it('downloads the backup and says when it is complete', async () => {
    const { container, status } = open([GARDEN]);
    expect(container.textContent).toContain('Olive Garden Ltd');

    await clickOn(container, 'Download backup');
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(new URL(String(url)).pathname).toBe('/backup');
    expect(init).toMatchObject({ method: 'POST', credentials: 'include' });
    expect(sentTo()).toEqual({ businessId: 'garden' });

    await arrive(() => server.enqueue(new Uint8Array(2_540_000)));
    expect(status()).toContain('2.5 MB');
    expect(status()).toContain('so far');
    expect(downloadFile).not.toHaveBeenCalled();

    await arrive(() => {
      server.enqueue(ZIP_END);
      server.close();
    });
    expect(status()).toContain('The backup is complete');
    expect(status()).toContain('Accounter backup Olive Garden Ltd 2027-01-03.zip');
    const file = downloadFile.mock.calls[0]![0];
    expect(file.name).toBe('Accounter backup Olive Garden Ltd 2027-01-03.zip');
    expect(file.type).toBe('application/zip');
    expect(file.size).toBe(2_540_022);
  });

  it('can be cancelled', async () => {
    const { container, status } = open([GARDEN]);
    await clickOn(container, 'Download backup');
    await arrive(() => server.enqueue(new Uint8Array(1_000_000)));

    await arrive(() => control(container, 'Cancel')!.click());
    expect(fetchMock.mock.calls[0]![1]!.signal!.aborted).toBe(true);
    expect(status()).toBe('');
    expect(control(container, 'Cancel')).toBeNull();
    expect(downloadFile).not.toHaveBeenCalled();
  });

  it('stops when the person leaves the page', async () => {
    const { container, unmount } = open([GARDEN]);
    await clickOn(container, 'Download backup');
    unmount();
    expect(fetchMock.mock.calls[0]![1]!.signal!.aborted).toBe(true);
  });

  it.each([
    ['breaks off', () => server.error(new TypeError('network error'))],
    ['ends too early', () => server.close()],
  ])('does not hand over half a file when the download %s', async (_, end) => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { container, status } = open([GARDEN]);
    await clickOn(container, 'Download backup');
    await arrive(() => server.enqueue(new Uint8Array(1_000_000)));
    await arrive(end);
    expect(status()).toBe('The download broke off before the end. Try again.');
    expect(downloadFile).not.toHaveBeenCalled();
    expect(control(container, 'Download backup')).toHaveProperty('disabled', false);
  });

  it.each([
    [401, 'SIGNED_OUT', 'You are not signed in in this browser.'],
    [403, 'NOT_ALLOWED', 'Only an owner or an accountant of a business can download its backup.'],
    [429, 'BUSY', 'Another backup is being made. Try again in a minute.'],
    [503, 'UNAVAILABLE', 'The backup could not be made. Try again in a minute.'],
    [500, 'SOMETHING_NEW', 'The backup could not be made. Try again in a minute.'],
  ])('tells why the server answers %i %s', async (httpStatus, code, text) => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    fetchMock.mockImplementation(async () =>
      Response.json({ error: { code } }, { status: httpStatus }),
    );
    const { container, status } = open([GARDEN]);
    await clickOn(container, 'Download backup');
    expect(status()).toBe(text);
  });

  it('has the person sign in again when the session ended, and goes on', async () => {
    fetchMock.mockResolvedValueOnce(
      Response.json({ error: { code: 'SIGNED_OUT' } }, { status: 401 }),
    );
    const { container, status } = open([GARDEN]);
    await clickOn(container, 'Download backup');
    expect(refreshAuth).toHaveBeenCalledOnce();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await arrive(() => {
      server.enqueue(ZIP_END);
      server.close();
    });
    expect(status()).toContain('The backup is complete');
  });

  it('asks for that once, and not for other refusals', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { container } = open([GARDEN]);
    for (const [httpStatus, times] of [
      [403, 0],
      [401, 1],
    ]) {
      fetchMock.mockImplementation(async () => Response.json({}, { status: httpStatus }));
      await clickOn(container, 'Download backup');
      expect(refreshAuth).toHaveBeenCalledTimes(times!);
    }
  });

  it('tells when there is no server to ask', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
    const { container, status } = open([GARDEN]);
    await clickOn(container, 'Download backup');
    expect(status()).toBe('The server could not be reached. Check your connection and try again.');
  });

  it('begins with the business that the app shows, when the person may have its books', async () => {
    const { container } = open([DEMO, GARDEN, CLIENT], 'client');
    expect(container.querySelector('[role="combobox"]')?.textContent).toBe('A client');
    await clickOn(container, 'Download backup');
    expect(sentTo()).toEqual({ businessId: 'client' });
  });

  it('asks for the business that was chosen, whichever the rest of the app shows', async () => {
    setBusinessScope(['client']);
    onTestFinished(() => setBusinessScope([]));
    const { container } = open([GARDEN, CLIENT], 'client');
    const mouse = { bubbles: true, button: 0, pointerType: 'mouse' };
    await act(async () => {
      container
        .querySelector('[role="combobox"]')!
        .dispatchEvent(new PointerEvent('pointerdown', mouse));
    });
    const options = [...document.querySelectorAll('[role="option"]')];
    expect(options.map(({ textContent }) => textContent)).toEqual(['Olive Garden Ltd', 'A client']);
    await act(async () => {
      options[0]!.dispatchEvent(new PointerEvent('pointermove', mouse));
      options[0]!.dispatchEvent(new PointerEvent('pointerup', mouse));
    });

    await clickOn(container, 'Download backup');
    expect(sentTo()).toEqual({ businessId: 'garden' });
    expect(fetchMock.mock.calls[0]![1]!.headers).not.toHaveProperty('x-business-scope');
  });

  it('leaves out businesses whose books the person may not have', async () => {
    const { container } = open([DEMO, GARDEN], 'demo');
    expect(container.querySelector('[role="combobox"]')).toBeNull();
    expect(container.textContent).not.toContain('Demo company');
    await clickOn(container, 'Download backup');
    expect(sentTo()).toEqual({ businessId: 'garden' });
  });

  it('says who can have a backup to whoever cannot', () => {
    const { container } = open([DEMO]);
    expect(control(container, 'Download backup')).toBeNull();
    expect(container.textContent).toContain(
      'Only an owner or an accountant of a business can download its backup.',
    );
  });
});
