import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  resetGraphqlActivityForTests,
  trackGraphqlRequest,
} from '../../helpers/graphql-activity.js';
import { resetAfterPageLoadForTests, useAfterPageLoad } from '../use-after-page-load.js';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const seen: boolean[] = [];

function Probe(): ReactElement {
  seen.push(useAfterPageLoad());
  return <span />;
}

/** Runs timers and lets the promises they settle reach React. */
async function advance(ms: number): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

describe('useAfterPageLoad', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.useFakeTimers();
    resetAfterPageLoadForTests();
    resetGraphqlActivityForTests();
    seen.length = 0;
    // An idle callback runs on the next task, as in a browser with nothing else to do.
    vi.stubGlobal('requestIdleCallback', (callback: () => void) => setTimeout(callback, 0));
    container = document.createElement('div');
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('holds back until the page has been quiet for a moment', async () => {
    act(() => root.render(<Probe />));
    expect(seen).toEqual([false]);

    await advance(200);
    expect(seen.at(-1)).toBe(false);

    await advance(100);
    expect(seen.at(-1)).toBe(true);
  });

  it('waits for the page requests in flight, and a moment after the last answer', async () => {
    let answer!: () => void;
    void trackGraphqlRequest(new Promise<void>(resolve => (answer = resolve)));
    act(() => root.render(<Probe />));

    await advance(1000);
    expect(seen.at(-1)).toBe(false);

    await act(async () => answer());
    await advance(200);
    expect(seen.at(-1)).toBe(false);

    await advance(100);
    expect(seen.at(-1)).toBe(true);
  });

  it('gives up waiting on a page that never goes quiet', async () => {
    void trackGraphqlRequest(new Promise<void>(() => {}));
    act(() => root.render(<Probe />));

    await advance(2900);
    expect(seen.at(-1)).toBe(false);

    await advance(400);
    expect(seen.at(-1)).toBe(true);
  });

  it('does not wait again once the first page has loaded', async () => {
    act(() => root.render(<Probe />));
    await advance(300);
    act(() => root.unmount());

    root = createRoot(container);
    seen.length = 0;
    act(() => root.render(<Probe />));
    expect(seen).toEqual([true]);
  });

  it('falls back to a task where the browser has no idle callback (Safari)', async () => {
    vi.stubGlobal('requestIdleCallback', undefined);
    act(() => root.render(<Probe />));
    await advance(300);
    expect(seen.at(-1)).toBe(true);
  });
});
