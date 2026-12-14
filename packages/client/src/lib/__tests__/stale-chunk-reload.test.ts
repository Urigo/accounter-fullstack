import { describe, expect, it, vi } from 'vitest';
import {
  installStaleChunkReload,
  isChunkLoadError,
  reloadForNewVersion,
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

describe('installStaleChunkReload', () => {
  it("reloads once on Vite's preload error and stops listening when removed", () => {
    const target = new EventTarget() as Window;
    const reload = vi.fn<() => void>();
    const location = window.location;
    Object.defineProperty(window, 'location', { configurable: true, value: { reload } });
    window.sessionStorage.clear();

    try {
      const uninstall = installStaleChunkReload(target);
      target.dispatchEvent(new Event('vite:preloadError', { cancelable: true }));
      target.dispatchEvent(new Event('vite:preloadError', { cancelable: true }));
      expect(reload).toHaveBeenCalledTimes(1);

      window.sessionStorage.clear();
      uninstall();
      target.dispatchEvent(new Event('vite:preloadError', { cancelable: true }));
      expect(reload).toHaveBeenCalledTimes(1);
    } finally {
      Object.defineProperty(window, 'location', { configurable: true, value: location });
      window.sessionStorage.clear();
    }
  });
});
