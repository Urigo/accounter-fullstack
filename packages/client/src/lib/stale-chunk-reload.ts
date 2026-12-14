/**
 * Recovers a tab that outlived a deploy.
 *
 * Each build names its chunks by content hash, and the host serves only the latest build. A tab
 * opened before a deploy still asks for the old chunk names when it first opens a screen, and gets
 * the app's `index.html` back (Cloudflare Pages answers an unknown path with it), so the dynamic
 * import fails. Loading the page again picks up the new build, so that is what we do, once.
 */

/** When the last automatic reload happened, so a chunk that keeps failing can't loop the page. */
const LAST_RELOAD_KEY = 'accounter:stale-chunk-reload-at';

/**
 * A chunk that still fails this soon after an automatic reload is not a stale tab (the network or
 * the host is down): leave the error on screen.
 */
export const STALE_CHUNK_RELOAD_COOLDOWN_MS = 60_000;

// Chrome, Firefox and Safari word a failed `import()` differently; Vite's CSS preload has its own.
const CHUNK_LOAD_ERROR_PATTERNS = [
  /failed to fetch dynamically imported module/i,
  /error loading dynamically imported module/i,
  /importing a module script failed/i,
  /is not a valid javascript mime type/i,
  /unable to preload css/i,
];

/** Whether an error is a chunk of the app that failed to load. */
export function isChunkLoadError(error: unknown): boolean {
  if (!(error instanceof Error)) {
    return false;
  }
  return CHUNK_LOAD_ERROR_PATTERNS.some(pattern => pattern.test(error.message));
}

type ReloadDependencies = {
  storage?: Pick<Storage, 'getItem' | 'setItem'>;
  reload?: () => void;
  now?: number;
};

/**
 * Reloads the page to load the latest build, unless it already did so within the cooldown.
 * Returns whether it reloaded.
 */
export function reloadForNewVersion({
  storage = window.sessionStorage,
  reload = () => window.location.reload(),
  now = Date.now(),
}: ReloadDependencies = {}): boolean {
  try {
    const last = Number(storage.getItem(LAST_RELOAD_KEY));
    if (last && now - last >= 0 && now - last < STALE_CHUNK_RELOAD_COOLDOWN_MS) {
      return false;
    }
    storage.setItem(LAST_RELOAD_KEY, String(now));
  } catch {
    // No session storage (blocked, or full): without it a reload could loop, so don't.
    return false;
  }
  reload();
  return true;
}

/**
 * Reloads the page when Vite reports a chunk that failed to load. Covers dynamic imports outside
 * the router too (a dialog's or a button's lazy code), which no route error element would catch;
 * failures of route screens also reach `ErrorBoundary`, which shares the same once-only reload.
 */
export function installStaleChunkReload(target: Window = window): () => void {
  const onPreloadError = (): void => {
    reloadForNewVersion();
  };
  target.addEventListener('vite:preloadError', onPreloadError);
  return () => target.removeEventListener('vite:preloadError', onPreloadError);
}
