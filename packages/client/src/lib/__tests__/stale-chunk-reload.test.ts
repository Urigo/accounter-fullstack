import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  installStaleChunkReload,
  isChunkLoadError,
  refreshBadSavedFiles,
  reloadForNewVersion,
  reloadWithFreshFiles,
  STALE_CHUNK_RELOAD_COOLDOWN_MS,
} from '../stale-chunk-reload.js';

function memoryStorage(initial: Record<string, string> = {}): Pick<Storage, 'getItem' | 'setItem'> {
  const values = new Map(Object.entries(initial));
  return {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => {
      values.set(key, value);
    },
  };
}

describe('isChunkLoadError', () => {
  it.each([
    // Chrome
    'Failed to fetch dynamically imported module: https://www.accounter.tax/assets/charge-AbC123.js',
    // Firefox
    'error loading dynamically imported module: https://www.accounter.tax/assets/charge-AbC123.js',
    // Safari
    'Importing a module script failed.',
    "'text/html' is not a valid JavaScript MIME type.",
    // Vite's CSS preload
    'Unable to preload CSS for /assets/charge-AbC123.css',
  ])('recognizes "%s"', message => {
    expect(isChunkLoadError(new TypeError(message))).toBe(true);
  });

  it('ignores other errors and non-errors', () => {
    expect(isChunkLoadError(new Error('Cannot read properties of undefined'))).toBe(false);
    expect(isChunkLoadError('Failed to fetch dynamically imported module')).toBe(false);
    expect(isChunkLoadError(null)).toBe(false);
  });
});

describe('reloadForNewVersion', () => {
  it('reloads and records when', () => {
    const storage = memoryStorage();
    const reload = vi.fn<() => void>();

    expect(reloadForNewVersion({ storage, reload, now: 1_000_000 })).toBe(true);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('does not reload again within the cooldown, so a chunk that keeps failing cannot loop', () => {
    const storage = memoryStorage();
    const reload = vi.fn<() => void>();

    reloadForNewVersion({ storage, reload, now: 1_000_000 });
    expect(
      reloadForNewVersion({
        storage,
        reload,
        now: 1_000_000 + STALE_CHUNK_RELOAD_COOLDOWN_MS - 1,
      }),
    ).toBe(false);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('reloads again after the cooldown, for the next deploy', () => {
    const storage = memoryStorage();
    const reload = vi.fn<() => void>();

    reloadForNewVersion({ storage, reload, now: 1_000_000 });
    expect(
      reloadForNewVersion({ storage, reload, now: 1_000_000 + STALE_CHUNK_RELOAD_COOLDOWN_MS }),
    ).toBe(true);
    expect(reload).toHaveBeenCalledTimes(2);
  });

  it('does not reload without session storage', () => {
    const reload = vi.fn<() => void>();
    const storage = {
      getItem: () => {
        throw new Error('SecurityError');
      },
      setItem: () => undefined,
    };

    expect(reloadForNewVersion({ storage, reload, now: 1_000_000 })).toBe(false);
    expect(reload).not.toHaveBeenCalled();
  });
});

/** A browser that saved `saved` files as HTML; the host answers `missing` files with HTML too. */
function stubFetch({ saved = [], missing = [] }: { saved?: string[]; missing?: string[] }) {
  const downloaded: string[] = [];
  const fetchStub = vi.fn<typeof fetch>(async (input, init) => {
    const url = String(input);
    const fromCache = init?.cache === 'force-cache';
    if (!fromCache) {
      downloaded.push(url);
    }
    const isHtml = (fromCache ? saved : missing).includes(url);
    return new Response('', {
      headers: { 'content-type': isHtml ? 'text/html; charset=utf-8' : 'application/javascript' },
    });
  });
  vi.stubGlobal('fetch', fetchStub);
  return { downloaded, fetchStub };
}

describe('refreshBadSavedFiles', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    document.head.innerHTML = '';
  });

  it('downloads again only the files saved as an HTML page', async () => {
    const { downloaded } = stubFetch({ saved: ['/assets/header-1.js'] });

    await refreshBadSavedFiles(['/assets/header-1.js', '/assets/table-1.js']);
    expect(downloaded).toEqual(['/assets/header-1.js']);
  });

  it("checks the build's scripts and stylesheets that the page asked for, and nothing else", async () => {
    const { fetchStub } = stubFetch({});
    const { origin } = window.location;
    vi.spyOn(performance, 'getEntriesByType').mockReturnValue(
      [
        `${origin}/assets/header-1.js`,
        `${origin}/assets/index-1.css`,
        `${origin}/assets/font-1.woff2`,
        `${origin}/graphql`,
        'https://elsewhere.example/assets/other-1.js',
      ].map(name => ({ name }) as PerformanceEntry),
    );
    document.head.innerHTML = `
      <link rel="modulepreload" href="/assets/header-1.js">
      <link rel="modulepreload" href="/assets/sidebar-1.js">
    `;

    await refreshBadSavedFiles();
    expect(fetchStub.mock.calls.map(([url]) => url)).toEqual([
      `${origin}/assets/header-1.js`,
      `${origin}/assets/index-1.css`,
      `${origin}/assets/sidebar-1.js`,
    ]);
  });

  it('reloads after the files are refreshed, and also when the network fails', async () => {
    const { downloaded } = stubFetch({ saved: [`${window.location.origin}/assets/header-1.js`] });
    document.head.innerHTML = '<link rel="modulepreload" href="/assets/header-1.js">';
    const reload = vi.fn<() => void>(() => expect(downloaded).toHaveLength(1));
    await reloadWithFreshFiles(reload);
    expect(reload).toHaveBeenCalledTimes(1);

    vi.stubGlobal('fetch', vi.fn<typeof fetch>().mockRejectedValue(new TypeError('offline')));
    const reloadOffline = vi.fn<() => void>();
    await reloadWithFreshFiles(reloadOffline);
    expect(reloadOffline).toHaveBeenCalledTimes(1);
  });
});

describe('installStaleChunkReload', () => {
  it("reloads once on Vite's preload error and stops listening when removed", async () => {
    const target = new EventTarget() as Window;
    const reload = vi.fn<() => void>();
    const location = window.location;
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: { reload, origin: location.origin },
    });
    window.sessionStorage.clear();

    try {
      const uninstall = installStaleChunkReload(target);
      target.dispatchEvent(new Event('vite:preloadError', { cancelable: true }));
      target.dispatchEvent(new Event('vite:preloadError', { cancelable: true }));
      await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(1));

      window.sessionStorage.clear();
      uninstall();
      target.dispatchEvent(new Event('vite:preloadError', { cancelable: true }));
      expect(window.sessionStorage).toHaveLength(0);
      expect(reload).toHaveBeenCalledTimes(1);
    } finally {
      Object.defineProperty(window, 'location', { configurable: true, value: location });
      window.sessionStorage.clear();
    }
  });
});
