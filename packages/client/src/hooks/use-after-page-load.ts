import { useEffect, useState } from 'react';
import { graphqlActivity } from '../helpers/graphql-activity.js';

/**
 * How long GraphQL traffic must have been quiet. It bridges the gap between the page's first
 * request and the next one, sent once a tab's code has arrived.
 */
const QUIET_MS = 250;
/** The longest the header waits for the page, however busy it stays. */
const MAX_WAIT_MS = 3000;
/** The longest the browser may hold the last step back when it never goes idle. */
const IDLE_TIMEOUT_MS = 1000;

/** Settles once the first page has loaded; the header's reads never wait again after that. */
let pageLoad: Promise<void> | null = null;
let pageLoaded = false;

function whenIdle(callback: () => void): void {
  if (typeof window.requestIdleCallback === 'function') {
    window.requestIdleCallback(callback, { timeout: IDLE_TIMEOUT_MS });
    return;
  }
  // Safari has no requestIdleCallback: a task after the current one still lets the page render.
  window.setTimeout(callback, 0);
}

function waitForPageLoad(): Promise<void> {
  pageLoad ??= new Promise<void>(resolve => {
    const started = performance.now();
    const check = (): void => {
      const now = performance.now();
      const { inFlight, lastAnsweredAt } = graphqlActivity();
      const quietFor = now - Math.max(lastAnsweredAt, started);
      if (now - started < MAX_WAIT_MS && (inFlight > 0 || quietFor < QUIET_MS)) {
        window.setTimeout(check, inFlight > 0 ? QUIET_MS : QUIET_MS - quietFor);
        return;
      }
      whenIdle(() => {
        pageLoaded = true;
        resolve();
      });
    };
    check();
  });
  return pageLoad;
}

/**
 * Whether the header and sidebar may send their own reads (counts and badges). False until the
 * page's own GraphQL requests have been answered and none has followed for a moment, and the
 * browser is idle; true from then on. Those reads then never compete with the page's for the
 * network, the server or the main thread. Pass the result as urql's `pause: !ready`.
 */
export function useAfterPageLoad(): boolean {
  const [ready, setReady] = useState(pageLoaded);
  useEffect(() => {
    if (ready) {
      return;
    }
    let mounted = true;
    void waitForPageLoad().then(() => {
      if (mounted) {
        setReady(true);
      }
    });
    return () => {
      mounted = false;
    };
  }, [ready]);
  return ready;
}

/** For tests: start the next render from a fresh page load. */
export function resetAfterPageLoadForTests(): void {
  pageLoad = null;
  pageLoaded = false;
}
